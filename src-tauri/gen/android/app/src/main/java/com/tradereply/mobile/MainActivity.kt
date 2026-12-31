package com.tradereply.mobile

import android.content.res.Configuration
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.roundToInt

class MainActivity : TauriActivity() {
  private var appWebView: WebView? = null

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    appWebView = webView
    webView.settings.textZoom = (resources.configuration.fontScale * 100).roundToInt()
    webView.settings.setSupportZoom(false)
    webView.settings.builtInZoomControls = false
    webView.settings.displayZoomControls = false
    webView.isVerticalScrollBarEnabled = false
    webView.isHorizontalScrollBarEnabled = false
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    appWebView?.settings?.textZoom = (newConfig.fontScale * 100).roundToInt()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    val content = findViewById<View>(android.R.id.content)
    val imeType = WindowInsetsCompat.Type.ime()
    val imeAnimations = mutableSetOf<WindowInsetsAnimationCompat>()
    var latestInsets: WindowInsetsCompat? = null

    fun applyPadding(insets: WindowInsetsCompat) {
      val safeArea = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val bottom = maxOf(safeArea.bottom, insets.getInsets(imeType).bottom)
      if (content.paddingLeft != safeArea.left || content.paddingTop != safeArea.top ||
          content.paddingRight != safeArea.right || content.paddingBottom != bottom) {
        content.setPadding(safeArea.left, safeArea.top, safeArea.right, bottom)
      }
    }

    ViewCompat.setWindowInsetsAnimationCallback(content, object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_STOP) {
      override fun onPrepare(animation: WindowInsetsAnimationCompat) {
        if (animation.typeMask and imeType != 0) imeAnimations.add(animation)
      }

      override fun onProgress(
        insets: WindowInsetsCompat,
        runningAnimations: MutableList<WindowInsetsAnimationCompat>
      ): WindowInsetsCompat {
        if (imeAnimations.isNotEmpty()) applyPadding(insets)
        return insets
      }

      override fun onEnd(animation: WindowInsetsAnimationCompat) {
        if (imeAnimations.remove(animation) && imeAnimations.isEmpty()) latestInsets?.let(::applyPadding)
      }
    })
    ViewCompat.setOnApplyWindowInsetsListener(content) { _, insets ->
      latestInsets = insets
      if (imeAnimations.isEmpty()) applyPadding(insets)
      // This container applies all insets. Preserve dispatch for AndroidX's animation calculation.
      insets.inset(insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or imeType))
    }
    ViewCompat.requestApplyInsets(content)
  }
}
