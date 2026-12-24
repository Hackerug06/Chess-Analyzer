import JSZip from 'jszip';

export interface KotlinProjectFile {
  path: string;
  label: string;
  description: string;
  content: string;
}

export const ANDROID_PROJECT_FILES: KotlinProjectFile[] = [
  {
    path: 'README_BUILD_APK.md',
    label: 'Build Guide (APK)',
    description: 'Step-by-step instructions to compile and sign the APK in Android Studio.',
    content: `# SmartChess AI — Android Studio Kotlin Source Project

This archive contains the native Android Kotlin source architecture for **SmartChess AI**, preconfigured with:
- \`gradle/libs.versions.toml\` (\`agp = "9.1.1"\`)
- \`.github/workflows/build-apk.yml\` (automatic GitHub Actions debug APK build + Release publishing)

## Requirements
- Android Studio or GitHub Actions (\`ubuntu-latest\`)
- JDK 17 (Temurin)
- Gradle 9.3.1
- OpenCV Android SDK 4.10+ (configured via Maven dependency)
- Local Stockfish \`arm64-v8a\` binary placed in \`app/src/main/jniLibs/arm64-v8a/libstockfish.so\` (optional for full local engine binary)
- Fair-play compliant use: designed for practice boards, consented casual games, and post-game review.

## Option A — Automatic APK Build via GitHub Actions
1. Extract this archive into a new empty GitHub repository.
2. Push to the \`main\` branch.
3. GitHub Actions automatically runs \`.github/workflows/build-apk.yml\`, verifies Java 17 and Gradle 9.3.1, builds \`app/build/outputs/apk/debug/app-debug.apk\`, uploads the \`app-debug-apk\` artifact, and publishes the APK directly under **GitHub Releases**.
4. Open the repository's **Releases** page on your phone to download the \`.apk\` file.

## Option B — Local Build in Android Studio
1. Extract this archive and open the folder in **Android Studio**.
2. Sync Gradle files (\`File > Sync Project with Gradle Files\`).
3. Run \`Build > Build Bundle(s) / APK(s) > Build APK(s)\`.
4. Locate your installable APK at \`app/build/outputs/apk/debug/app-debug.apk\`.

## Permissions Used
- \`FOREGROUND_SERVICE\` & \`FOREGROUND_SERVICE_MEDIA_PROJECTION\`: Real-time user-approved screen capture.
- \`SYSTEM_ALERT_WINDOW\`: Movable and resizable floating screen-mirroring panel.
- \`POST_NOTIFICATIONS\`: Persistent capture control notification (Android 13+).
`,
  },
  {
    path: 'gradle/libs.versions.toml',
    label: 'gradle/libs.versions.toml',
    description: 'Gradle version catalog pinned to AGP 9.1.1.',
    content: `[versions]
agp = "9.1.1"
kotlin = "2.0.21"
ksp = "2.0.21-1.0.27"

[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
kotlin-android = { id = "org.jetbrains.kotlin.android", version.ref = "kotlin" }
kotlin-compose = { id = "org.jetbrains.kotlin.plugin.compose", version.ref = "kotlin" }
ksp = { id = "com.google.devtools.ksp", version.ref = "ksp" }
`,
  },
  {
    path: '.github/workflows/build-apk.yml',
    label: 'build-apk.yml (CI)',
    description: 'GitHub Actions workflow for Java 17, Gradle 9.3.1, debug APK build, artifact upload, and Release publishing.',
    content: `name: Build Debug APK

on:
  push:
    branches:
      - main
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build-debug-apk:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Temurin Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Verify Java environment
        shell: bash
        run: |
          set -euo pipefail
          java -version
          echo "JAVA_HOME=\${JAVA_HOME:-<unset>}"
          VERSION_RAW="\$(java -version 2>&1 | head -n 1 | sed -E 's/.*"([0-9]+)(\\..+)?".*/\\1/')"
          if [[ ! "\$VERSION_RAW" =~ ^[0-9]+$ ]]; then
            echo "::error::Could not detect active Java major version."
            exit 1
          fi
          if (( VERSION_RAW < 17 )); then
            echo "::error::Java 17 or newer is required, detected Java \$VERSION_RAW."
            exit 1
          fi
          echo "Verified Java major version: \$VERSION_RAW"

      - name: Set up Gradle 9.3.1
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '9.3.1'

      - name: Create temporary debug keystore
        shell: bash
        run: |
          set -euo pipefail
          if [ ! -f "./debug.keystore" ]; then
            "\$JAVA_HOME/bin/keytool" -genkeypair \\
              -v \\
              -keystore ./debug.keystore \\
              -storepass android \\
              -alias androiddebugkey \\
              -keypass android \\
              -dname "CN=Android Debug,O=Android,C=US" \\
              -keyalg RSA \\
              -keysize 2048 \\
              -validity 10000 >/dev/null 2>&1
          fi
          if [ ! -f "./debug.keystore" ]; then
            echo "::error::Temporary debug keystore creation failed."
            exit 1
          fi
          echo "Temporary debug keystore is ready."

      - name: Build debug APK
        shell: bash
        run: gradle :app:assembleDebug --stacktrace --no-daemon

      - name: Verify debug APK
        shell: bash
        run: |
          set -euo pipefail
          EXPECTED="app/build/outputs/apk/debug/app-debug.apk"
          if [ ! -e "\$EXPECTED" ]; then
            echo "::error::Expected debug APK not found at \$EXPECTED"
            if [ -d "app/build/outputs/apk" ]; then
              echo "Discovered APK files under app/build/outputs/apk:"
              find app/build/outputs/apk -type f -name "*.apk" -print
            fi
            exit 1
          fi
          if [ ! -f "\$EXPECTED" ] || [ ! -s "\$EXPECTED" ] || [[ "\$EXPECTED" != *.apk ]]; then
            echo "::error::Invalid APK file at \$EXPECTED"
            exit 1
          fi
          echo "Verified APK: \$EXPECTED"

      - name: Upload debug APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: app-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
          if-no-files-found: error

      - name: Prepare APK release asset
        id: prepare_asset
        shell: bash
        run: |
          set -euo pipefail
          ASSET_DIR="\$(mktemp -d)"
          REPO_NAME="\${GITHUB_REPOSITORY#*/}"
          SAFE_REPO="\$(echo "\$REPO_NAME" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9._-]+/-/g; s/^-+//; s/-+$//')"
          if [ -z "\$SAFE_REPO" ]; then
            SAFE_REPO="android-app"
          fi
          ASSET_NAME="\${SAFE_REPO}-debug-build-\${GITHUB_RUN_NUMBER}.apk"
          ASSET_PATH="\${ASSET_DIR}/\${ASSET_NAME}"
          cp "app/build/outputs/apk/debug/app-debug.apk" "\$ASSET_PATH"
          if [ ! -s "\$ASSET_PATH" ]; then
            echo "::error::Failed to copy verified APK to release asset path."
            exit 1
          fi
          echo "asset_name=\$ASSET_NAME" >> "\$GITHUB_OUTPUT"
          echo "asset_path=\$ASSET_PATH" >> "\$GITHUB_OUTPUT"

      - name: Publish APK to GitHub Releases
        id: publish_release
        continue-on-error: true
        env:
          GH_TOKEN: \${{ github.token }}
        shell: bash
        run: |
          set -euo pipefail
          gh --version
          ASSET_PATH="\${{ steps.prepare_asset.outputs.asset_path }}"
          ASSET_NAME="\${{ steps.prepare_asset.outputs.asset_name }}"
          if [ ! -f "\$ASSET_PATH" ] || [ ! -s "\$ASSET_PATH" ] || [[ "\$ASSET_PATH" != *.apk ]]; then
            echo "::error::Prepared release asset is missing or invalid."
            exit 1
          fi
          TAG="debug-apk-build-\${GITHUB_RUN_NUMBER}-\${GITHUB_RUN_ATTEMPT}"
          TITLE="Debug APK Build #\${GITHUB_RUN_NUMBER}"
          NOTES=\$(cat <<EOF
          This is an automatically generated debug APK built by GitHub Actions.

          - GitHub Actions run number: \${GITHUB_RUN_NUMBER}
          - GitHub Actions run attempt: \${GITHUB_RUN_ATTEMPT}
          - Source commit SHA: \${GITHUB_SHA}

          This APK is intended for testing only. It is not a Play Store production release and is signed only with a temporary debug keystore.
          EOF
          )
          gh release create "\$TAG" "\$ASSET_PATH" \\
            --title "\$TITLE" \\
            --notes "\$NOTES" \\
            --target "\${GITHUB_SHA}" \\
            --latest
          echo "release_tag=\$TAG" >> "\$GITHUB_OUTPUT"
          echo "release_title=\$TITLE" >> "\$GITHUB_OUTPUT"
          echo "asset_name=\$ASSET_NAME" >> "\$GITHUB_OUTPUT"

      - name: Report APK download result
        if: always()
        env:
          GH_TOKEN: \${{ github.token }}
        shell: bash
        run: |
          set -euo pipefail
          if [ "\${{ steps.publish_release.outcome }}" = "success" ]; then
            TAG="\${{ steps.publish_release.outputs.release_tag }}"
            TITLE="\${{ steps.publish_release.outputs.release_title }}"
            ASSET_NAME="\${{ steps.publish_release.outputs.asset_name }}"
            RELEASE_URL="\$(gh release view "\$TAG" --json url --jq .url)"
            echo "Release Tag: \$TAG"
            echo "Release Title: \$TITLE"
            echo "Release URL: \$RELEASE_URL"
            echo "APK Asset: \$ASSET_NAME"
            {
              echo "### Debug APK Ready"
              echo "- **Release:** [\$TITLE](\$RELEASE_URL)"
              echo "- **Tag:** \\\`\$TAG\\\`"
              echo "- **Asset:** \\\`\$ASSET_NAME\\\` (download directly from the release **Assets** section)"
              echo "- **Backup artifact:** \\\`app-debug-apk\\\` is also available in this workflow run."
            } >> "\$GITHUB_STEP_SUMMARY"
          elif [ "\${{ steps.publish_release.outcome }}" = "failure" ]; then
            echo "::warning::GitHub Release publishing failed, but the APK build succeeded and artifact app-debug-apk remains available."
            {
              echo "### Debug APK Built (Release Publishing Failed)"
              echo "- The APK build and artifact upload succeeded."
              echo "- Download the backup artifact named \\\`app-debug-apk\\\` from this workflow run."
              echo "- GitHub Release publishing did not complete; check the **Publish APK to GitHub Releases** step log."
            } >> "\$GITHUB_STEP_SUMMARY"
          else
            echo "::warning::Build did not reach release publishing. Check earlier workflow steps."
          fi
`,
  },
  {
    path: 'settings.gradle.kts',
    label: 'settings.gradle.kts',
    description: 'Root Gradle settings and Maven repositories.',
    content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        maven { url = uri("https://jitpack.io") }
    }
}

rootProject.name = "SmartChessAI"
include(":app")
`,
  },
  {
    path: 'gradle.properties',
    label: 'gradle.properties',
    description: 'AndroidX and Gradle JVM build flags.',
    content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
kotlin.code.style=official
`,
  },
  {
    path: 'build.gradle.kts',
    label: 'build.gradle.kts',
    description: 'Top-level Gradle plugins referencing gradle/libs.versions.toml.',
    content: `plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.ksp) apply false
}
`,
  },
  {
    path: 'app/build.gradle.kts',
    label: 'app/build.gradle.kts',
    description: 'Android module dependencies including Compose, Room, OpenCV, and chesslib.',
    content: `plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
}

android {
    namespace = "com.smartchess.ai"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.smartchess.ai"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "1.0.2"

        ndk {
            abiFilters += listOf("armeabi-v7a", "arm64-v8a")
        }
    }

    val localDebugKeystore = rootProject.file("debug.keystore")
    signingConfigs {
        getByName("debug") {
            if (localDebugKeystore.exists()) {
                storeFile = localDebugKeystore
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildFeatures {
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.11.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.navigation:navigation-compose:2.8.4")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.lifecycle:lifecycle-service:2.8.7")

    // Room local persistence
    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")

    // Chess rules & legal move validation
    implementation("com.github.bhlangonijr:chesslib:1.3.4")

    // OpenCV Android SDK
    implementation("org.opencv:opencv:4.10.0")

    // Coroutines
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
`,
  },
  {
    path: 'app/src/main/AndroidManifest.xml',
    label: 'AndroidManifest.xml',
    description: 'Permissions for MediaProjection capture and floating WindowManager overlay.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <application
        android:allowBackup="true"
        android:label="SmartChess AI"
        android:theme="@android:style/Theme.Material.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".capture.MediaProjectionService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="mediaProjection" />

        <service
            android:name=".overlay.FloatingOverlayService"
            android:enabled="true"
            android:exported="false" />
    </application>
</manifest>
`,
  },
  {
    path: 'app/src/main/java/com/smartchess/ai/capture/MediaProjectionService.kt',
    label: 'MediaProjectionService.kt',
    description: 'Native screen mirroring service using MediaProjection, VirtualDisplay, and ImageReader.',
    content: `package com.smartchess.ai.capture

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

class MediaProjectionService : Service() {

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null

    @Volatile
    private var isPaused: Boolean = false

    companion object {
        const val CHANNEL_ID = "smartchess_capture_channel"
        const val NOTIFICATION_ID = 1042
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_DATA = "result_data"
        const val ACTION_PAUSE = "com.smartchess.ai.PAUSE"
        const val ACTION_RESUME = "com.smartchess.ai.RESUME"
        const val ACTION_STOP = "com.smartchess.ai.STOP"

        private val _latestFrame = MutableStateFlow<Bitmap?>(null)
        val latestFrame: StateFlow<Bitmap?> = _latestFrame

        private val _isCapturing = MutableStateFlow(false)
        val isCapturing: StateFlow<Boolean> = _isCapturing
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        captureThread = HandlerThread("SmartChessCapture").apply { start() }
        captureHandler = Handler(captureThread!!.looper)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_PAUSE -> { isPaused = true; return START_NOT_STICKY }
            ACTION_RESUME -> { isPaused = false; return START_NOT_STICKY }
            ACTION_STOP -> { stopSelf(); return START_NOT_STICKY }
        }

        val notification = buildNotification("SmartChess AI screen mirroring active")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        val code = intent?.getIntExtra(EXTRA_RESULT_CODE, -1) ?: -1
        val data = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(EXTRA_DATA)
        }

        if (code != -1 && data != null) {
            val mgr = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            mediaProjection = mgr.getMediaProjection(code, data).also { proj ->
                proj.registerCallback(object : MediaProjection.Callback() {
                    override fun onStop() {
                        releaseCapture()
                        stopSelf()
                    }
                }, captureHandler)
            }
            startVirtualDisplay()
            _isCapturing.value = true
        }

        return START_NOT_STICKY
    }

    private fun startVirtualDisplay() {
        val metrics = resources.displayMetrics
        val width = (metrics.widthPixels * 0.5f).toInt().coerceAtLeast(360)
        val height = (metrics.heightPixels * 0.5f).toInt().coerceAtLeast(640)
        val dpi = metrics.densityDpi

        imageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2).apply {
            setOnImageAvailableListener({ reader ->
                val image = reader.acquireLatestImage() ?: return@setOnImageAvailableListener
                if (isPaused) {
                    image.close()
                    return@setOnImageAvailableListener
                }
                val plane = image.planes[0]
                val buffer = plane.buffer
                val pixelStride = plane.pixelStride
                val rowStride = plane.rowStride
                val rowPadding = rowStride - pixelStride * width
                val bmp = Bitmap.createBitmap(
                    width + rowPadding / pixelStride,
                    height,
                    Bitmap.Config.ARGB_8888
                )
                bmp.copyPixelsFromBuffer(buffer)
                image.close()
                _latestFrame.value = Bitmap.createBitmap(bmp, 0, 0, width, height)
            }, captureHandler)
        }

        virtualDisplay = mediaProjection?.createVirtualDisplay(
            "SmartChessMirror",
            width,
            height,
            dpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader!!.surface,
            null,
            captureHandler
        )
    }

    private fun releaseCapture() {
        virtualDisplay?.release()
        imageReader?.close()
        mediaProjection?.stop()
        virtualDisplay = null
        imageReader = null
        mediaProjection = null
        _isCapturing.value = false
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Screen Mirroring",
            NotificationManager.IMPORTANCE_LOW
        )
        val mgr = getSystemService(NotificationManager::class.java)
        mgr.createNotificationChannel(channel)
    }

    private fun buildNotification(text: String): Notification =
        Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("SmartChess AI")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setOngoing(true)
            .build()

    override fun onDestroy() {
        releaseCapture()
        captureThread?.quitSafely()
        super.onDestroy()
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/smartchess/ai/overlay/FloatingOverlayService.kt',
    label: 'FloatingOverlayService.kt',
    description: 'System-level movable and resizable floating analysis panel via WindowManager.',
    content: `package com.smartchess.ai.overlay

import android.annotation.SuppressLint
import android.app.Service
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.IBinder
import android.view.Gravity
import android.view.MotionEvent
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView

class FloatingOverlayService : Service() {

    private lateinit var windowManager: WindowManager
    private lateinit var overlayView: LinearLayout
    private lateinit var params: WindowManager.LayoutParams

    override fun onBind(intent: Intent?): IBinder? = null

    @SuppressLint("ClickableViewAccessibility", "SetTextI18n")
    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager

        params = WindowManager.LayoutParams(
            720,
            420,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 40
            y = 180
        }

        overlayView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(28, 20, 28, 20)
            setBackgroundColor(Color.parseColor("#E60F1629"))
        }

        val header = TextView(this).apply {
            text = "SmartChess AI — Floating Analysis"
            setTextColor(Color.WHITE)
            textSize = 14f
        }

        val candidateLabel = TextView(this).apply {
            text = "Best move: waiting for captured board..."
            setTextColor(Color.parseColor("#93C5FD"))
            textSize = 13f
            setPadding(0, 14, 0, 8)
        }

        overlayView.addView(header)
        overlayView.addView(candidateLabel)

        var startX = 0
        var startY = 0
        var touchX = 0f
        var touchY = 0f

        overlayView.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    startX = params.x
                    startY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.x = startX + (event.rawX - touchX).toInt()
                    params.y = startY + (event.rawY - touchY).toInt()
                    windowManager.updateViewLayout(overlayView, params)
                    true
                }
                else -> false
            }
        }

        windowManager.addView(overlayView, params)
    }

    override fun onDestroy() {
        if (::overlayView.isInitialized) {
            windowManager.removeView(overlayView)
        }
        super.onDestroy()
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/smartchess/ai/vision/OpenCvBoardDetector.kt',
    label: 'OpenCvBoardDetector.kt',
    description: 'OpenCV contour/perspective chessboard detector with 64-square slicing and confidence output.',
    content: `package com.smartchess.ai.vision

import android.graphics.Bitmap
import org.opencv.android.Utils
import org.opencv.core.Mat
import org.opencv.core.MatOfPoint
import org.opencv.core.MatOfPoint2f
import org.opencv.core.Point
import org.opencv.core.Rect
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc
import kotlin.math.abs

data class SquareObservation(
    val rank: Int,
    val file: Int,
    val occupied: Boolean,
    val isWhitePiece: Boolean?,
    val confidence: Float
)

data class BoardDetectionOutput(
    val found: Boolean,
    val bounds: Rect?,
    val overallConfidence: Float,
    val uncertainCount: Int,
    val squares: List<SquareObservation>
)

class OpenCvBoardDetector {

    fun detectBoard(bitmap: Bitmap): BoardDetectionOutput {
        val rgba = Mat()
        Utils.bitmapToMat(bitmap, rgba)

        val gray = Mat()
        Imgproc.cvtColor(rgba, gray, Imgproc.COLOR_RGBA2GRAY)
        Imgproc.GaussianBlur(gray, gray, Size(5.0, 5.0), 0.0)

        val edges = Mat()
        Imgproc.Canny(gray, edges, 50.0, 150.0)

        val contours = ArrayList<MatOfPoint>()
        val hierarchy = Mat()
        Imgproc.findContours(edges, contours, hierarchy, Imgproc.RETR_EXTERNAL, Imgproc.CHAIN_APPROX_SIMPLE)

        var bestRect: Rect? = null
        var bestArea = 0.0

        for (contour in contours) {
            val peri = Imgproc.arcLength(MatOfPoint2f(*contour.toArray()), true)
            val approx = MatOfPoint2f()
            Imgproc.approxPolyDP(MatOfPoint2f(*contour.toArray()), approx, 0.02 * peri, true)
            if (approx.total() == 4L) {
                val r = Imgproc.boundingRect(contour)
                val aspect = r.width.toDouble() / r.height.coerceAtLeast(1)
                val area = r.width.toDouble() * r.height.toDouble()
                if (aspect in 0.80..1.25 && area > bestArea) {
                    bestArea = area
                    bestRect = r
                }
            }
        }

        if (bestRect == null) {
            return BoardDetectionOutput(false, null, 0f, 64, emptyList())
        }

        val warped = Mat(gray, bestRect)
        val cellW = warped.cols() / 8
        val cellH = warped.rows() / 8
        val squares = ArrayList<SquareObservation>(64)
        var uncertain = 0
        var confSum = 0f

        for (r in 0 until 8) {
            for (c in 0 until 8) {
                val roi = Rect(c * cellW, r * cellH, cellW, cellH)
                val cell = Mat(warped, roi)
                val cellEdges = Mat()
                Imgproc.Canny(cell, cellEdges, 40.0, 120.0)
                val density = org.opencv.core.Core.countNonZero(cellEdges).toFloat() / (cellW * cellH).coerceAtLeast(1)
                val mean = org.opencv.core.Core.mean(cell).\`val\`[0]
                val occupied = density > 0.08f
                val conf = if (occupied) (0.65f + density).coerceAtMost(0.96f) else (0.90f - density).coerceAtLeast(0.55f)
                if (abs(density - 0.08f) < 0.015f) uncertain++
                confSum += conf
                squares.add(
                    SquareObservation(
                        rank = 8 - r,
                        file = c,
                        occupied = occupied,
                        isWhitePiece = if (occupied) mean > 135.0 else null,
                        confidence = conf
                    )
                )
            }
        }

        return BoardDetectionOutput(
            found = true,
            bounds = bestRect,
            overallConfidence = confSum / 64f,
            uncertainCount = uncertain,
            squares = squares
        )
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/smartchess/ai/engine/StockfishEngine.kt',
    label: 'StockfishEngine.kt',
    description: 'Local Stockfish UCI process wrapper with configurable depth, movetime, and Multi-PV parsing.',
    content: `package com.smartchess.ai.engine

import com.github.bhlangonijr.chesslib.Board
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter

data class EngineCandidate(
    val multiPvRank: Int,
    val uciMove: String,
    val scoreCp: Int,
    val mateIn: Int?,
    val pv: List<String>
)

class StockfishEngine(private val binaryPath: String) {
    private var process: Process? = null
    private var writer: BufferedWriter? = null
    private var reader: BufferedReader? = null

    suspend fun start() = withContext(Dispatchers.IO) {
        process = ProcessBuilder(binaryPath).redirectErrorStream(true).start()
        writer = BufferedWriter(OutputStreamWriter(process!!.outputStream))
        reader = BufferedReader(InputStreamReader(process!!.inputStream))
        send("uci")
        waitFor("uciok")
        send("setoption name Threads value 2")
        send("setoption name Hash value 64")
        send("isready")
        waitFor("readyok")
    }

    suspend fun analyze(
        fen: String,
        depth: Int = 14,
        moveTimeMs: Int = 1200,
        multiPv: Int = 3
    ): List<EngineCandidate> = withContext(Dispatchers.IO) {
        val board = Board().apply { loadFromFen(fen) }
        val legalUcis = board.legalMoves().map { it.toString() }.toSet()

        send("setoption name MultiPV value $multiPv")
        send("position fen $fen")
        send("go depth $depth movetime $moveTimeMs")

        val results = LinkedHashMap<Int, EngineCandidate>()
        while (true) {
            val line = reader?.readLine() ?: break
            if (line.startsWith("info ") && line.contains(" pv ")) {
                val parsed = parseInfoLine(line) ?: continue
                if (parsed.uciMove in legalUcis) {
                    results[parsed.multiPvRank] = parsed
                }
            }
            if (line.startsWith("bestmove")) break
        }
        results.values.sortedBy { it.multiPvRank }
    }

    private fun parseInfoLine(line: String): EngineCandidate? {
        val tokens = line.split(" ")
        val pvIndex = tokens.indexOf("pv")
        if (pvIndex == -1 || pvIndex + 1 >= tokens.size) return null

        val mpvIdx = tokens.indexOf("multipv")
        val rank = if (mpvIdx != -1) tokens[mpvIdx + 1].toIntOrNull() ?: 1 else 1
        val cpIdx = tokens.indexOf("cp")
        val mateIdx = tokens.indexOf("mate")

        val scoreCp = if (cpIdx != -1) tokens[cpIdx + 1].toIntOrNull() ?: 0 else 0
        val mateIn = if (mateIdx != -1) tokens[mateIdx + 1].toIntOrNull() else null
        val pv = tokens.subList(pvIndex + 1, tokens.size)
        return EngineCandidate(rank, pv.first(), scoreCp, mateIn, pv)
    }

    private fun send(cmd: String) {
        writer?.write(cmd)
        writer?.newLine()
        writer?.flush()
    }

    private fun waitFor(token: String) {
        while (true) {
            val line = reader?.readLine() ?: break
            if (line.contains(token)) break
        }
    }

    fun stop() {
        runCatching {
            send("quit")
            process?.destroy()
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/smartchess/ai/data/ChessDatabase.kt',
    label: 'ChessDatabase.kt',
    description: 'Room local database entity, DAO, and database singleton for saved analyses.',
    content: `package com.smartchess.ai.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "saved_positions")
data class SavedPositionEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val title: String,
    val fen: String,
    val bestMove: String,
    val scoreCp: Int,
    val depth: Int,
    val createdAt: Long = System.currentTimeMillis()
)

@Dao
interface SavedPositionDao {
    @Query("SELECT * FROM saved_positions ORDER BY createdAt DESC")
    fun observeAll(): Flow<List<SavedPositionEntity>>

    @Insert
    suspend fun insert(item: SavedPositionEntity)

    @Query("DELETE FROM saved_positions WHERE id = :id")
    suspend fun deleteById(id: Long)
}

@Database(entities = [SavedPositionEntity::class], version = 1, exportSchema = false)
abstract class ChessDatabase : RoomDatabase() {
    abstract fun savedPositionDao(): SavedPositionDao

    companion object {
        @Volatile private var instance: ChessDatabase? = null

        fun get(context: Context): ChessDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    ChessDatabase::class.java,
                    "smartchess.db"
                ).build().also { instance = it }
            }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/smartchess/ai/MainActivity.kt',
    label: 'MainActivity.kt',
    description: 'Jetpack Compose entry point with MediaProjection launcher and 4-tab navigation shell.',
    content: `package com.smartchess.ai

import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.smartchess.ai.capture.MediaProjectionService
import com.smartchess.ai.overlay.FloatingOverlayService

class MainActivity : ComponentActivity() {

    private val captureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK && result.data != null) {
            val svc = Intent(this, MediaProjectionService::class.java).apply {
                putExtra(MediaProjectionService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(MediaProjectionService.EXTRA_DATA, result.data)
            }
            startForegroundService(svc)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                SmartChessHome(
                    onStartMirroring = {
                        val mgr = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                        captureLauncher.launch(mgr.createScreenCaptureIntent())
                    },
                    onToggleOverlay = {
                        if (!Settings.canDrawOverlays(this)) {
                            startActivity(
                                Intent(
                                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                    Uri.parse("package:$packageName")
                                )
                            )
                        } else {
                            startService(Intent(this, FloatingOverlayService::class.java))
                        }
                    }
                )
            }
        }
    }
}

@Composable
fun SmartChessHome(
    onStartMirroring: () -> Unit,
    onToggleOverlay: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF060913))
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text("SmartChess AI", color = Color.White, style = MaterialTheme.typography.headlineMedium)
        Text(
            "Native MediaProjection screen mirroring, OpenCV board recognition, and local Stockfish analysis for practice and study.",
            color = Color(0xFF94A3B8)
        )
        Button(onClick = onStartMirroring) { Text("Start Screen Mirroring") }
        Button(onClick = onToggleOverlay) { Text("Open Floating Analysis Panel") }
    }
}
`,
  },
];

export interface WorkflowConfig {
  branch: string;
  autoOnPush: boolean;
  allowManualDispatch: boolean;
  autoPublishRelease: boolean;
}

export const DEFAULT_WORKFLOW_CONFIG: WorkflowConfig = {
  branch: 'main',
  autoOnPush: true,
  allowManualDispatch: true,
  autoPublishRelease: true,
};

export function generateBuildApkWorkflowYaml(config: WorkflowConfig): string {
  const safeBranch = (config.branch || 'main').trim() || 'main';
  const triggers: string[] = [];
  if (config.autoOnPush) {
    triggers.push(`  push:\n    branches:\n      - ${safeBranch}`);
  }
  if (config.allowManualDispatch || triggers.length === 0) {
    triggers.push(`  workflow_dispatch:`);
  }

  const releaseSteps = config.autoPublishRelease
    ? `
      - name: Prepare APK release asset
        id: prepare_asset
        shell: bash
        run: |
          set -euo pipefail
          ASSET_DIR="$(mktemp -d)"
          REPO_NAME="\${GITHUB_REPOSITORY#*/}"
          SAFE_REPO="$(echo "$REPO_NAME" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9._-]+/-/g; s/^-+//; s/-+$//')"
          if [ -z "$SAFE_REPO" ]; then
            SAFE_REPO="android-app"
          fi
          ASSET_NAME="\${SAFE_REPO}-debug-build-\${GITHUB_RUN_NUMBER}.apk"
          ASSET_PATH="\${ASSET_DIR}/\${ASSET_NAME}"
          cp "app/build/outputs/apk/debug/app-debug.apk" "$ASSET_PATH"
          if [ ! -s "$ASSET_PATH" ]; then
            echo "::error::Failed to copy verified APK to release asset path."
            exit 1
          fi
          echo "asset_name=$ASSET_NAME" >> "$GITHUB_OUTPUT"
          echo "asset_path=$ASSET_PATH" >> "$GITHUB_OUTPUT"

      - name: Publish APK to GitHub Releases
        id: publish_release
        continue-on-error: true
        env:
          GH_TOKEN: \${{ github.token }}
        shell: bash
        run: |
          set -euo pipefail
          gh --version
          ASSET_PATH="\${{ steps.prepare_asset.outputs.asset_path }}"
          ASSET_NAME="\${{ steps.prepare_asset.outputs.asset_name }}"
          if [ ! -f "$ASSET_PATH" ] || [ ! -s "$ASSET_PATH" ] || [[ "$ASSET_PATH" != *.apk ]]; then
            echo "::error::Prepared release asset is missing or invalid."
            exit 1
          fi
          TAG="debug-apk-build-\${GITHUB_RUN_NUMBER}-\${GITHUB_RUN_ATTEMPT}"
          TITLE="Debug APK Build #\${GITHUB_RUN_NUMBER}"
          NOTES=$(cat <<EOF
          This is an automatically generated debug APK built by GitHub Actions.

          - GitHub Actions run number: \${GITHUB_RUN_NUMBER}
          - GitHub Actions run attempt: \${GITHUB_RUN_ATTEMPT}
          - Source commit SHA: \${GITHUB_SHA}

          This APK is intended for testing only. It is not a Play Store production release and is signed only with a temporary debug keystore.
          EOF
          )
          gh release create "$TAG" "$ASSET_PATH" \\
            --title "$TITLE" \\
            --notes "$NOTES" \\
            --target "\${GITHUB_SHA}" \\
            --latest
          echo "release_tag=$TAG" >> "$GITHUB_OUTPUT"
          echo "release_title=$TITLE" >> "$GITHUB_OUTPUT"
          echo "asset_name=$ASSET_NAME" >> "$GITHUB_OUTPUT"

      - name: Report APK download result
        if: always()
        env:
          GH_TOKEN: \${{ github.token }}
        shell: bash
        run: |
          set -euo pipefail
          if [ "\${{ steps.publish_release.outcome }}" = "success" ]; then
            TAG="\${{ steps.publish_release.outputs.release_tag }}"
            TITLE="\${{ steps.publish_release.outputs.release_title }}"
            ASSET_NAME="\${{ steps.publish_release.outputs.asset_name }}"
            RELEASE_URL="$(gh release view "$TAG" --json url --jq .url)"
            echo "Release Tag: $TAG"
            echo "Release Title: $TITLE"
            echo "Release URL: $RELEASE_URL"
            echo "APK Asset: $ASSET_NAME"
            {
              echo "### Debug APK Ready"
              echo "- **Release:** [$TITLE]($RELEASE_URL)"
              echo "- **Tag:** \`$TAG\`"
              echo "- **Asset:** \`$ASSET_NAME\` (download directly from the release **Assets** section)"
              echo "- **Backup artifact:** \`app-debug-apk\` is also available in this workflow run."
            } >> "$GITHUB_STEP_SUMMARY"
          elif [ "\${{ steps.publish_release.outcome }}" = "failure" ]; then
            echo "::warning::GitHub Release publishing failed, but the APK build succeeded and artifact app-debug-apk remains available."
            {
              echo "### Debug APK Built (Release Publishing Failed)"
              echo "- The APK build and artifact upload succeeded."
              echo "- Download the backup artifact named \`app-debug-apk\` from this workflow run."
              echo "- GitHub Release publishing did not complete; check the **Publish APK to GitHub Releases** step log."
            } >> "$GITHUB_STEP_SUMMARY"
          else
            echo "::warning::Build did not reach release publishing. Check earlier workflow steps."
          fi`
    : '';

  return `name: Build Debug APK

on:
${triggers.join('\n')}

permissions:
  contents: write

jobs:
  build-debug-apk:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up Temurin Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Verify Java environment
        shell: bash
        run: |
          set -euo pipefail
          java -version
          echo "JAVA_HOME=\${JAVA_HOME:-<unset>}"
          VERSION_RAW="$(java -version 2>&1 | head -n 1 | sed -E 's/.*"([0-9]+)(\\..+)?".*/\\1/')"
          if [[ ! "$VERSION_RAW" =~ ^[0-9]+$ ]]; then
            echo "::error::Could not detect active Java major version."
            exit 1
          fi
          if (( VERSION_RAW < 17 )); then
            echo "::error::Java 17 or newer is required, detected Java $VERSION_RAW."
            exit 1
          fi
          echo "Verified Java major version: $VERSION_RAW"

      - name: Set up Gradle 9.3.1
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '9.3.1'

      - name: Create temporary debug keystore
        shell: bash
        run: |
          set -euo pipefail
          if [ ! -f "./debug.keystore" ]; then
            "$JAVA_HOME/bin/keytool" -genkeypair \\
              -v \\
              -keystore ./debug.keystore \\
              -storepass android \\
              -alias androiddebugkey \\
              -keypass android \\
              -dname "CN=Android Debug,O=Android,C=US" \\
              -keyalg RSA \\
              -keysize 2048 \\
              -validity 10000 >/dev/null 2>&1
          fi
          if [ ! -f "./debug.keystore" ]; then
            echo "::error::Temporary debug keystore creation failed."
            exit 1
          fi
          echo "Temporary debug keystore is ready."

      - name: Build debug APK
        shell: bash
        run: gradle :app:assembleDebug --stacktrace --no-daemon

      - name: Verify debug APK
        shell: bash
        run: |
          set -euo pipefail
          EXPECTED="app/build/outputs/apk/debug/app-debug.apk"
          if [ ! -e "$EXPECTED" ]; then
            echo "::error::Expected debug APK not found at $EXPECTED"
            if [ -d "app/build/outputs/apk" ]; then
              echo "Discovered APK files under app/build/outputs/apk:"
              find app/build/outputs/apk -type f -name "*.apk" -print
            fi
            exit 1
          fi
          if [ ! -f "$EXPECTED" ] || [ ! -s "$EXPECTED" ] || [[ "$EXPECTED" != *.apk ]]; then
            echo "::error::Invalid APK file at $EXPECTED"
            exit 1
          fi
          echo "Verified APK: $EXPECTED"

      - name: Upload debug APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: app-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
          if-no-files-found: error${releaseSteps}
`;
}

export function downloadWorkflowFile(config: WorkflowConfig = DEFAULT_WORKFLOW_CONFIG): void {
  const yaml = generateBuildApkWorkflowYaml(config);
  const blob = new Blob([yaml], { type: 'text/yaml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'build-apk.yml';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadAndroidProjectZip(
  workflowConfig: WorkflowConfig = DEFAULT_WORKFLOW_CONFIG
): Promise<void> {
  const zip = new JSZip();
  for (const file of ANDROID_PROJECT_FILES) {
    const content =
      file.path === '.github/workflows/build-apk.yml'
        ? generateBuildApkWorkflowYaml(workflowConfig)
        : file.content;
    zip.file(file.path, content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'SmartChessAI-Android.zip';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

