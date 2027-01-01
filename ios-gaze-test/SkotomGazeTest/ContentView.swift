import SwiftUI

struct ContentView: View {
    @StateObject private var engine = GazeEngine()
    @State private var showScotoma = true
    @State private var showLogSheet = false

    private let sampleText = """
    Karaburun sahilindeki eski taş tuz deposu, yedi kişilik bir ekip tarafından seramik atölyesine dönüştürüldü. Yapının kuzeye bakan üç kemerli penceresi güneş ışığını dengeli biçimde içeri aldığından kurutma rafları bu duvara yerleştirildi. Atölyede üretilen kaseler fırına verilmeden önce kırk sekiz saat boyunca arka odada bekletilir.
    """

    var body: some View {
        GeometryReader { geo in
            ZStack {
                Color(red: 0.973, green: 0.976, blue: 0.980).ignoresSafeArea()

                if !engine.isSupported {
                    unsupportedView
                } else {
                    mainInterface(size: geo.size)

                    if engine.phase == .calibration || engine.phase == .validation {
                        calibrationOverlay(size: geo.size)
                    } else if engine.phase == .result, let rec = engine.lastRecord {
                        resultOverlay(record: rec)
                    }
                }
            }
            .onAppear {
                engine.updateScreenSize(geo.size)
                engine.startSession()
            }
            .onChange(of: geo.size) { newSize in
                engine.updateScreenSize(newSize)
            }
            .onDisappear {
                engine.stopSession()
            }
            .sheet(isPresented: $showLogSheet) {
                logSheetView
            }
        }
    }

    private var unsupportedView: some View {
        VStack(spacing: 12) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.largeTitle)
                .foregroundColor(.orange)
            Text("TrueDepth Desteklenmiyor")
                .font(.title2.bold())
            Text("Bu test gerçek iPhone Face ID (TrueDepth) donanımı gerektirir. Lütfen iPhone 13 üzerinde çalıştırın.")
                .multilineTextAlignment(.center)
                .foregroundColor(.secondary)
                .padding(.horizontal)
        }
    }

    private func mainInterface(size: CGSize) -> some View {
        VStack(spacing: 0) {
            // Top Status Bar
            HStack(spacing: 10) {
                Circle()
                    .fill(engine.faceDetected ? (engine.isBlinking ? Color.orange : Color.green) : Color.red)
                    .frame(width: 10, height: 10)
                Text("\(Int(engine.faceDistanceCm)) cm")
                    .font(.caption.monospacedDigit().bold())
                Text("\(engine.fps) FPS")
                    .font(.caption.monospacedDigit())
                    .foregroundColor(.secondary)
                Spacer()
                if let last = engine.lastRecord {
                    Text(String(format: "%.2f° (%.1f mm)", last.errorDeg, last.errorMm))
                        .font(.caption.monospacedDigit().bold())
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(last.passed ? Color.green.opacity(0.18) : Color.red.opacity(0.18))
                        .foregroundColor(last.passed ? .green : .red)
                        .clipShape(Capsule())
                }
                Text("\(engine.passedCount)/\(engine.records.count)")
                    .font(.caption.monospacedDigit().bold())
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Color.blue.opacity(0.14))
                    .clipShape(Capsule())
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Color.white)
            .overlay(Divider(), alignment: .bottom)

            // Live Reading Stage with Gaze Dot & Optional 2.5° Scotoma Circle
            ZStack {
                Text(sampleText)
                    .font(.system(size: 21, weight: .medium))
                    .lineSpacing(10)
                    .foregroundColor(Color(red: 0.07, green: 0.08, blue: 0.10))
                    .padding(.horizontal, 24)

                if engine.isCalibrated {
                    let gx = engine.gazeNorm.x * size.width
                    let gy = engine.gazeNorm.y * (size.height - 130)
                    let scotomaRadiusPt = max(
                        28,
                        CGFloat(tan(2.5 * Double.pi / 180.0) * (engine.faceDistanceCm * 10.0) * GazeEngine.ptPerMm)
                    )

                    if showScotoma {
                        Circle()
                            .fill(Color.gray.opacity(0.88))
                            .frame(width: scotomaRadiusPt * 2, height: scotomaRadiusPt * 2)
                            .position(x: gx, y: gy)
                            .allowsHitTesting(false)
                    } else {
                        Circle()
                            .stroke(Color.blue, lineWidth: 2)
                            .background(Circle().fill(Color.blue.opacity(0.28)))
                            .frame(width: 24, height: 24)
                            .position(x: gx, y: gy)
                            .allowsHitTesting(false)
                    }
                } else {
                    VStack {
                        Spacer()
                        Text("Başlamak için aşağıdan \"9+4 Kalibrasyon\" düğmesine basın.")
                            .font(.footnote.bold())
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(Color.black.opacity(0.82))
                            .foregroundColor(.white)
                            .clipShape(Capsule())
                            .padding(.bottom, 16)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()

            // Bottom Action Bar
            HStack(spacing: 10) {
                Button {
                    engine.startCalibration()
                } label: {
                    Label("9+4 Kalibrasyon", systemImage: "scope")
                        .font(.subheadline.bold())
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)

                Button {
                    showScotoma.toggle()
                } label: {
                    Image(systemName: showScotoma ? "circle.fill" : "circle.dashed")
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
                .accessibilityLabel("Skotom Önizleme")

                Button {
                    showLogSheet = true
                } label: {
                    Text("(\(engine.records.count))")
                        .font(.subheadline.monospacedDigit().bold())
                }
                .buttonStyle(.bordered)
                .controlSize(.large)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Color.white)
            .overlay(Divider(), alignment: .top)
        }
    }

    private func calibrationOverlay(size: CGSize) -> some View {
        let isValidation = engine.phase == .validation
        let targetColor = isValidation ? Color.cyan : Color.red

        return ZStack {
            Color(red: 0.04, green: 0.06, blue: 0.09).opacity(0.98).ignoresSafeArea()

            VStack(spacing: 8) {
                Text(isValidation
                     ? "Doğrulama \(engine.targetIndex) / \(engine.targetTotal)"
                     : "Kalibrasyon \(engine.targetIndex) / \(engine.targetTotal)")
                    .font(.title3.bold())
                    .foregroundColor(.white)
                Text(isValidation ? "Mavi noktaya odaklanın" : "Başınızı sabit tutarak kırmızı noktaya bakın")
                    .font(.footnote)
                    .foregroundColor(.gray)

                if !engine.warningText.isEmpty {
                    Text(engine.warningText)
                        .font(.caption.bold())
                        .padding(.horizontal, 12)
                        .padding(.vertical, 4)
                        .background(Color.red.opacity(0.28))
                        .foregroundColor(.white)
                        .clipShape(Capsule())
                }

                Button("İptal") {
                    engine.cancelCalibration()
                }
                .buttonStyle(.bordered)
                .tint(.white)
                .padding(.top, 4)

                Spacer()
            }
            .padding(.top, 40)

            // Target dot + shrinking progress ring
            ZStack {
                Circle()
                    .stroke(targetColor.opacity(0.45), lineWidth: 4)
                    .frame(width: 48, height: 48)
                    .scaleEffect(1.0 - engine.pointProgress * 0.55)
                Circle()
                    .fill(targetColor)
                    .overlay(Circle().stroke(Color.white, lineWidth: 2))
                    .frame(width: 14, height: 14)
            }
            .position(
                x: engine.targetNorm.x * size.width,
                y: engine.targetNorm.y * size.height
            )
            .animation(.easeOut(duration: 0.2), value: engine.targetNorm)
        }
    }

    private func resultOverlay(record: CalibrationRecord) -> some View {
        ZStack {
            Color.black.opacity(0.75).ignoresSafeArea()
            VStack(spacing: 16) {
                Text(record.passed ? "Doğrulama Geçti (≤ 1.5°)" : "Hata Eşiğin Üstünde (> 1.5°)")
                    .font(.title3.bold())
                    .foregroundColor(record.passed ? .green : .red)

                HStack(spacing: 16) {
                    VStack {
                        Text("Açısal Hata").font(.caption).foregroundColor(.secondary)
                        Text(String(format: "%.2f°", record.errorDeg))
                            .font(.title.bold().monospacedDigit())
                    }
                    VStack {
                        Text("Fiziksel Hata").font(.caption).foregroundColor(.secondary)
                        Text(String(format: "%.1f mm", record.errorMm))
                            .font(.title.bold().monospacedDigit())
                    }
                }

                Text(String(format: "Mesafe: %.1f cm  •  %.1f pt  •  %d FPS", record.distanceCm, record.errorPt, record.fps))
                    .font(.caption.monospacedDigit())
                    .foregroundColor(.secondary)

                Text("10× Test İlerlemesi: \(engine.passedCount) / \(engine.records.count) geçti")
                    .font(.subheadline.bold())
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Color.blue.opacity(0.16))
                    .clipShape(Capsule())

                HStack(spacing: 12) {
                    Button("Yeniden Kalibre Et") {
                        engine.dismissResult()
                        engine.startCalibration()
                    }
                    .buttonStyle(.bordered)

                    Button("Devam Et") {
                        engine.dismissResult()
                    }
                    .buttonStyle(.borderedProminent)
                }
            }
            .padding(24)
            .background(Color(UIColor.secondarySystemBackground))
            .clipShape(RoundedRectangle(cornerRadius: 16))
            .padding(.horizontal, 24)
        }
    }

    private var logSheetView: some View {
        NavigationStack {
            List {
                if engine.records.isEmpty {
                    Text("Henüz kalibrasyon kaydı yok.")
                        .foregroundColor(.secondary)
                } else {
                    ForEach(engine.records.reversed()) { r in
                        HStack {
                            Text("#\(r.testNo)").bold().monospacedDigit()
                            VStack(alignment: .leading, spacing: 2) {
                                Text(String(format: "%.2f°  (%.1f mm / %.1f pt)", r.errorDeg, r.errorMm, r.errorPt))
                                    .font(.subheadline.bold().monospacedDigit())
                                Text(String(format: "%.1f cm  •  %d FPS", r.distanceCm, r.fps))
                                    .font(.caption.monospacedDigit())
                                    .foregroundColor(.secondary)
                            }
                            Spacer()
                            Text(r.passed ? "Geçti" : "Kaldı")
                                .font(.caption.bold())
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                .background(r.passed ? Color.green.opacity(0.2) : Color.red.opacity(0.2))
                                .foregroundColor(r.passed ? .green : .red)
                                .clipShape(Capsule())
                        }
                    }
                }
            }
            .navigationTitle("10× Test (\(engine.passedCount)/\(engine.records.count))")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Temizle", role: .destructive) {
                        engine.clearRecords()
                    }
                    .disabled(engine.records.isEmpty)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    ShareLink(item: engine.exportCSV(), preview: SharePreview("iphone_gaze_10x.csv")) {
                        Label("CSV Paylaş", systemImage: "square.and.arrow.up")
                    }
                    .disabled(engine.records.isEmpty)
                }
                ToolbarItem(placement: .bottomBar) {
                    Button("Kapat") {
                        showLogSheet = false
                    }
                }
            }
        }
    }
}
