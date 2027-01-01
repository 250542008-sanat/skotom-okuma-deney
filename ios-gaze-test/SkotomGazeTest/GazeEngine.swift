import Foundation
import ARKit
import SwiftUI
import simd

// MARK: - Data Models

struct CalibrationRecord: Identifiable, Codable {
    var id: Int { testNo }
    let testNo: Int
    let timestamp: String
    let errorDeg: Double
    let errorMm: Double
    let errorPt: Double
    let distanceCm: Double
    let passed: Bool
    let fps: Int
}

struct RidgeModel {
    let means: [Double]
    let stds: [Double]
    let weights: [Double]

    func predict(_ features: [Double]) -> Double {
        var out = weights[0]
        for j in 1..<weights.count {
            out += weights[j] * ((features[j] - means[j]) / stds[j])
        }
        return out
    }
}

// MARK: - One-Euro Filter

final class LowPassFilter {
    private var initialized = false
    private var y: Double = 0

    func filter(_ value: Double, alpha: Double) -> Double {
        if !initialized {
            initialized = true
            y = value
            return value
        }
        y = alpha * value + (1.0 - alpha) * y
        return y
    }

    func reset() {
        initialized = false
        y = 0
    }
}

final class OneEuroFilter1D {
    private let minCutoff: Double
    private let beta: Double
    private let dCutoff: Double
    private let xFilter = LowPassFilter()
    private let dxFilter = LowPassFilter()
    private var lastTime: TimeInterval?
    private var lastRaw: Double = 0

    init(minCutoff: Double = 1.5, beta: Double = 3.0, dCutoff: Double = 1.0) {
        self.minCutoff = minCutoff
        self.beta = beta
        self.dCutoff = dCutoff
    }

    private func alpha(cutoff: Double, dt: Double) -> Double {
        let tau = 1.0 / (2.0 * Double.pi * max(cutoff, 1e-4))
        return 1.0 / (1.0 + tau / max(dt, 1e-4))
    }

    func filter(_ value: Double, timestamp: TimeInterval) -> Double {
        guard let prev = lastTime else {
            lastTime = timestamp
            lastRaw = value
            _ = dxFilter.filter(0, alpha: 1.0)
            return xFilter.filter(value, alpha: 1.0)
        }
        let dt = max(timestamp - prev, 1.0 / 240.0)
        lastTime = timestamp
        let dx = (value - lastRaw) / dt
        lastRaw = value
        let edx = dxFilter.filter(dx, alpha: alpha(cutoff: dCutoff, dt: dt))
        let cutoff = minCutoff + beta * abs(edx)
        return xFilter.filter(value, alpha: alpha(cutoff: cutoff, dt: dt))
    }

    func reset() {
        lastTime = nil
        lastRaw = 0
        xFilter.reset()
        dxFilter.reset()
    }
}

final class OneEuroFilter2D {
    private let fx = OneEuroFilter1D(minCutoff: 1.5, beta: 3.0, dCutoff: 1.0)
    private let fy = OneEuroFilter1D(minCutoff: 1.5, beta: 3.0, dCutoff: 1.0)

    func filter(_ pt: CGPoint, timestamp: TimeInterval) -> CGPoint {
        CGPoint(
            x: fx.filter(Double(pt.x), timestamp: timestamp),
            y: fy.filter(Double(pt.y), timestamp: timestamp)
        )
    }

    func reset() {
        fx.reset()
        fy.reset()
    }
}

// MARK: - Math Helpers

private func solveLinearSystem(_ aInput: [[Double]], _ bInput: [Double]) -> [Double] {
    let n = bInput.count
    var m = aInput.enumerated().map { idx, row in row + [bInput[idx]] }

    for col in 0..<n {
        var pivotRow = col
        var maxAbs = abs(m[col][col])
        if col + 1 < n {
            for r in (col + 1)..<n {
                let v = abs(m[r][col])
                if v > maxAbs {
                    maxAbs = v
                    pivotRow = r
                }
            }
        }
        if maxAbs < 1e-12 {
            m[col][col] = 1e-12
        } else if pivotRow != col {
            m.swapAt(col, pivotRow)
        }
        let pivot = m[col][col]
        if col + 1 < n {
            for r in (col + 1)..<n {
                let factor = m[r][col] / pivot
                for c in col...n {
                    m[r][c] -= factor * m[col][c]
                }
            }
        }
    }

    var x = Array(repeating: 0.0, count: n)
    for i in stride(from: n - 1, through: 0, by: -1) {
        var sum = m[i][n]
        if i + 1 < n {
            for c in (i + 1)..<n {
                sum -= m[i][c] * x[c]
            }
        }
        x[i] = sum / m[i][i]
    }
    return x
}

private func fitRidge(_ xInput: [[Double]], _ yInput: [Double], lambda: Double = 0.002) -> RidgeModel {
    let n = xInput.count
    let d = xInput[0].count
    var means = Array(repeating: 0.0, count: d)
    var stds = Array(repeating: 1.0, count: d)

    for j in 1..<d {
        let sum = xInput.reduce(0.0) { $0 + $1[j] }
        let mean = sum / Double(n)
        let variance = xInput.reduce(0.0) { acc, row in
            let diff = row[j] - mean
            return acc + diff * diff
        } / Double(n)
        let std = sqrt(variance)
        means[j] = mean
        stds[j] = std > 1e-7 ? std : 1.0
    }

    let z = xInput.map { row in
        (0..<d).map { j in j == 0 ? 1.0 : (row[j] - means[j]) / stds[j] }
    }

    var a = Array(repeating: Array(repeating: 0.0, count: d), count: d)
    var b = Array(repeating: 0.0, count: d)

    for i in 0..<n {
        let zi = z[i]
        let yi = yInput[i]
        for r in 0..<d {
            b[r] += zi[r] * yi
            for c in 0..<d {
                a[r][c] += zi[r] * zi[c]
            }
        }
    }

    for j in 1..<d {
        a[j][j] += lambda * Double(n)
    }
    a[0][0] += 1e-9

    let weights = solveLinearSystem(a, b)
    return RidgeModel(means: means, stds: stds, weights: weights)
}

private func median(_ values: [Double]) -> Double {
    guard !values.isEmpty else { return 0 }
    let sorted = values.sorted()
    let mid = sorted.count / 2
    if sorted.count % 2 == 0 {
        return 0.5 * (sorted[mid - 1] + sorted[mid])
    }
    return sorted[mid]
}

private func filterOutliersMAD(_ samples: [[Double]]) -> [[Double]] {
    guard samples.count >= 6 else { return samples }
    let dims = [1, 2]
    let stats = dims.map { idx -> (Int, Double, Double) in
        let col = samples.map { $0[idx] }
        let med = median(col)
        let mad = max(median(col.map { abs($0 - med) }), 1e-5)
        return (idx, med, mad)
    }
    let kept = samples.filter { row in
        stats.allSatisfy { idx, med, mad in
            abs(row[idx] - med) <= 2.8 * 1.4826 * mad
        }
    }
    return kept.count >= max(4, samples.count / 2) ? kept : samples
}

// MARK: - GazeEngine

@MainActor
final class GazeEngine: NSObject, ObservableObject, ARSessionDelegate {
    enum Phase {
        case idle
        case calibration
        case validation
        case result
    }

    // iPhone 13 (6.1" OLED): 390pt / 64.2mm ≈ 6.07 pt/mm
    static let ptPerMm: Double = 6.07
    static let passThresholdDeg: Double = 1.5
    private static let storageKey = "ios_gaze_calib_log_v1"

    static let calibrationPoints: [CGPoint] = [
        CGPoint(x: 0.12, y: 0.14), CGPoint(x: 0.50, y: 0.14), CGPoint(x: 0.88, y: 0.14),
        CGPoint(x: 0.12, y: 0.50), CGPoint(x: 0.50, y: 0.50), CGPoint(x: 0.88, y: 0.50),
        CGPoint(x: 0.12, y: 0.86), CGPoint(x: 0.50, y: 0.86), CGPoint(x: 0.88, y: 0.86),
    ]

    static let validationPoints: [CGPoint] = [
        CGPoint(x: 0.28, y: 0.28),
        CGPoint(x: 0.72, y: 0.28),
        CGPoint(x: 0.28, y: 0.72),
        CGPoint(x: 0.72, y: 0.72),
    ]

    @Published var isSupported = ARFaceTrackingConfiguration.isSupported
    @Published var faceDetected = false
    @Published var isBlinking = false
    @Published var faceDistanceCm: Double = 35.0
    @Published var fps: Int = 0
    @Published var gazeNorm = CGPoint(x: 0.5, y: 0.5)
    @Published var isCalibrated = false

    @Published var phase: Phase = .idle
    @Published var targetNorm = CGPoint(x: 0.5, y: 0.5)
    @Published var targetIndex: Int = 0
    @Published var targetTotal: Int = 9
    @Published var pointProgress: Double = 0
    @Published var warningText: String = ""
    @Published var lastRecord: CalibrationRecord?
    @Published var records: [CalibrationRecord] = []

    private let session = ARSession()
    private let filter = OneEuroFilter2D()

    private var modelX: RidgeModel?
    private var modelY: RidgeModel?
    private var latestFeatures: [Double]?

    private var frameCount = 0
    private var fpsStart: TimeInterval = 0
    private var screenSize: CGSize = CGSize(width: 390, height: 844)

    private var calibTask: Task<Void, Never>?
    private var prevSnapshot: (RidgeModel?, RidgeModel?, Bool, CalibrationRecord?)?

    override init() {
        super.init()
        loadRecords()
        session.delegate = self
    }

    var passedCount: Int {
        records.filter(\.passed).count
    }

    func updateScreenSize(_ size: CGSize) {
        if size.width > 50 && size.height > 50 {
            screenSize = size
        }
    }

    func startSession() {
        guard ARFaceTrackingConfiguration.isSupported else {
            isSupported = false
            return
        }
        let config = ARFaceTrackingConfiguration()
        config.maximumNumberOfTrackedFaces = 1
        config.isLightEstimationEnabled = false
        session.run(config, options: [.resetTracking, .removeExistingAnchors])
    }

    func stopSession() {
        calibTask?.cancel()
        session.pause()
    }

    func startCalibration() {
        guard phase != .calibration && phase != .validation else { return }
        prevSnapshot = (modelX, modelY, isCalibrated, lastRecord)
        phase = .calibration
        warningText = ""

        calibTask = Task { [weak self] in
            guard let self else { return }
            await self.runCalibrationSequence()
        }
    }

    func cancelCalibration() {
        calibTask?.cancel()
        calibTask = nil
        restoreSnapshot()
        phase = .idle
        warningText = ""
        pointProgress = 0
    }

    func dismissResult() {
        phase = .idle
    }

    func clearRecords() {
        records = []
        lastRecord = nil
        saveRecords()
    }

    func exportCSV() -> String {
        var lines = ["TestNo,ZamanDamgasi,Hata_deg,Hata_mm,Hata_pt,Mesafe_cm,Gecti,FPS"]
        for r in records {
            lines.append(
                "\(r.testNo),\(r.timestamp),\(String(format: "%.2f", r.errorDeg))," +
                "\(String(format: "%.2f", r.errorMm)),\(String(format: "%.1f", r.errorPt))," +
                "\(String(format: "%.1f", r.distanceCm)),\(r.passed),\(r.fps)"
            )
        }
        return lines.joined(separator: "\n")
    }

    private func restoreSnapshot() {
        if let snap = prevSnapshot {
            modelX = snap.0
            modelY = snap.1
            isCalibrated = snap.2
            lastRecord = snap.3
            filter.reset()
        }
        prevSnapshot = nil
    }

    private func runCalibrationSequence() async {
        var allX: [[Double]] = []
        var allYX: [Double] = []
        var allYY: [Double] = []

        // Phase 1: 9-point calibration
        targetTotal = Self.calibrationPoints.count
        for (i, pt) in Self.calibrationPoints.enumerated() {
            if Task.isCancelled { restoreSnapshot(); return }
            targetIndex = i + 1
            targetNorm = pt
            pointProgress = 0

            try? await Task.sleep(nanoseconds: 420_000_000)
            if Task.isCancelled { restoreSnapshot(); return }

            var samples: [[Double]] = []
            let needed = 24
            let deadline = CACurrentMediaTime() + 3.5

            while samples.count < needed && CACurrentMediaTime() < deadline {
                if Task.isCancelled { restoreSnapshot(); return }
                if faceDetected && !isBlinking, let feat = latestFeatures {
                    warningText = ""
                    samples.append(feat)
                    pointProgress = Double(samples.count) / Double(needed)
                    try? await Task.sleep(nanoseconds: 28_000_000)
                } else {
                    warningText = !faceDetected ? "Yüz algılanamadı — kameraya bakın" : "Göz kırpma — bekleyin"
                    try? await Task.sleep(nanoseconds: 35_000_000)
                }
            }

            guard samples.count >= 5 else {
                warningText = "\(i + 1). noktada yeterli veri alınamadı."
                try? await Task.sleep(nanoseconds: 1_200_000_000)
                restoreSnapshot()
                phase = .idle
                return
            }

            let clean = filterOutliersMAD(samples)
            for row in clean {
                allX.append(row)
                allYX.append(Double(pt.x))
                allYY.append(Double(pt.y))
            }
        }

        // Fit compact 6-dim Ridge Regression
        modelX = fitRidge(allX, allYX, lambda: 0.002)
        modelY = fitRidge(allX, allYY, lambda: 0.002)
        isCalibrated = true
        filter.reset()

        // Phase 2: 4-point independent validation
        phase = .validation
        targetTotal = Self.validationPoints.count
        var pointErrorsPt: [Double] = []
        var distancesCm: [Double] = []

        for (i, pt) in Self.validationPoints.enumerated() {
            if Task.isCancelled { restoreSnapshot(); return }
            targetIndex = i + 1
            targetNorm = pt
            pointProgress = 0

            try? await Task.sleep(nanoseconds: 460_000_000)
            if Task.isCancelled { restoreSnapshot(); return }

            var predsX: [Double] = []
            var predsY: [Double] = []
            var dList: [Double] = []
            let needed = 18
            let deadline = CACurrentMediaTime() + 3.0

            while predsX.count < needed && CACurrentMediaTime() < deadline {
                if Task.isCancelled { restoreSnapshot(); return }
                if faceDetected && !isBlinking {
                    warningText = ""
                    predsX.append(Double(gazeNorm.x))
                    predsY.append(Double(gazeNorm.y))
                    dList.append(faceDistanceCm)
                    pointProgress = Double(predsX.count) / Double(needed)
                    try? await Task.sleep(nanoseconds: 28_000_000)
                } else {
                    warningText = !faceDetected ? "Yüz algılanamadı — kameraya bakın" : "Göz kırpma — bekleyin"
                    try? await Task.sleep(nanoseconds: 35_000_000)
                }
            }

            guard predsX.count >= 4 else {
                warningText = "\(i + 1). doğrulama noktasında yeterli veri alınamadı."
                try? await Task.sleep(nanoseconds: 1_200_000_000)
                restoreSnapshot()
                phase = .idle
                return
            }

            let px = median(predsX)
            let py = median(predsY)
            let errPt = hypot((px - Double(pt.x)) * Double(screenSize.width),
                              (py - Double(pt.y)) * Double(screenSize.height))
            pointErrorsPt.append(errPt)
            distancesCm.append(median(dList))
        }

        warningText = ""
        let meanErrPt = pointErrorsPt.reduce(0, +) / Double(pointErrorsPt.count)
        let meanErrMm = meanErrPt / Self.ptPerMm
        let meanDistCm = max(15.0, distancesCm.reduce(0, +) / Double(distancesCm.count))
        let errDeg = atan2(meanErrMm, meanDistCm * 10.0) * 180.0 / Double.pi
        let passed = errDeg <= Self.passThresholdDeg

        let nextNo = (records.map(\.testNo).max() ?? 0) + 1
        let iso = ISO8601DateFormatter().string(from: Date())
        let rec = CalibrationRecord(
            testNo: nextNo,
            timestamp: iso,
            errorDeg: (errDeg * 100).rounded() / 100,
            errorMm: (meanErrMm * 100).rounded() / 100,
            errorPt: (meanErrPt * 10).rounded() / 10,
            distanceCm: (meanDistCm * 10).rounded() / 10,
            passed: passed,
            fps: fps
        )
        records.append(rec)
        lastRecord = rec
        saveRecords()
        prevSnapshot = nil
        phase = .result
    }

    // MARK: - ARSessionDelegate

    nonisolated func session(_ session: ARSession, didUpdate anchors: [ARAnchor]) {
        guard let face = anchors.compactMap({ $0 as? ARFaceAnchor }).first,
              let frame = session.currentFrame else {
            Task { @MainActor in
                self.faceDetected = false
                self.isBlinking = false
            }
            return
        }

        // Convert both eyes from face space -> world space -> camera space
        let camFromFace = simd_inverse(frame.camera.transform) * face.transform
        let camFromLeft = camFromFace * face.leftEyeTransform
        let camFromRight = camFromFace * face.rightEyeTransform

        let leftOrigin = SIMD3<Float>(camFromLeft.columns.3.x, camFromLeft.columns.3.y, camFromLeft.columns.3.z)
        let rightOrigin = SIMD3<Float>(camFromRight.columns.3.x, camFromRight.columns.3.y, camFromRight.columns.3.z)
        let eyeOrigin = 0.5 * (leftOrigin + rightOrigin)

        let leftDir = simd_normalize(SIMD3<Float>(camFromLeft.columns.2.x, camFromLeft.columns.2.y, camFromLeft.columns.2.z))
        let rightDir = simd_normalize(SIMD3<Float>(camFromRight.columns.2.x, camFromRight.columns.2.y, camFromRight.columns.2.z))
        let eyeDir = simd_normalize(leftDir + rightDir)

        let blinkL = face.blendShapes[.eyeBlinkLeft]?.doubleValue ?? 0
        let blinkR = face.blendShapes[.eyeBlinkRight]?.doubleValue ?? 0
        let blinking = max(blinkL, blinkR) > 0.45

        // Intersect binocular gaze ray with screen plane (z = 0 in camera space)
        guard abs(eyeDir.z) > 0.05 else { return }
        let t = -eyeOrigin.z / eyeDir.z
        let ix = Double(eyeOrigin.x + t * eyeDir.x)
        let iy = Double(eyeOrigin.y + t * eyeDir.y)
        let distCm = Double(abs(eyeOrigin.z)) * 100.0
        let features = [1.0, ix, iy, ix * ix, iy * iy, ix * iy]
        let ts = frame.timestamp

        Task { @MainActor in
            self.frameCount += 1
            if self.fpsStart == 0 {
                self.fpsStart = ts
            } else if ts - self.fpsStart >= 0.5 {
                self.fps = Int((Double(self.frameCount) / (ts - self.fpsStart)).rounded())
                self.frameCount = 0
                self.fpsStart = ts
            }

            self.faceDetected = true
            self.isBlinking = blinking
            self.faceDistanceCm = distCm
            self.latestFeatures = features

            if !blinking, let mx = self.modelX, let my = self.modelY {
                let rawX = max(-0.05, min(1.05, mx.predict(features)))
                let rawY = max(-0.05, min(1.05, my.predict(features)))
                let filtered = self.filter.filter(CGPoint(x: rawX, y: rawY), timestamp: ts)
                self.gazeNorm = CGPoint(
                    x: max(0, min(1, filtered.x)),
                    y: max(0, min(1, filtered.y))
                )
            }
        }
    }

    // MARK: - Persistence

    private func loadRecords() {
        guard let data = UserDefaults.standard.data(forKey: Self.storageKey),
              let decoded = try? JSONDecoder().decode([CalibrationRecord].self, from: data) else {
            return
        }
        records = decoded
        lastRecord = decoded.last
    }

    private func saveRecords() {
        if let data = try? JSONEncoder().encode(records) {
            UserDefaults.standard.set(data, forKey: Self.storageKey)
        }
    }
}
