package com.motherland.app

import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import com.motherland.app.ime.MotherlandKeyboardService
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {

    private lateinit var rootLayout: FrameLayout
    private lateinit var mainWebView: WebView
    private var overlayContainer: LinearLayout? = null
    private var overlayWebView: WebView? = null

    private val motherlandUrl = "https://ais-pre-oi7vb2566czzjq6lsx4y5l-659697151808.asia-east1.run.app"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        rootLayout = FrameLayout(this)
        setContentView(rootLayout)

        CookieManager.getInstance().setAcceptCookie(true)

        mainWebView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            configureWebView(this)
            addJavascriptInterface(NativeBrowserBridge(), "MotherlandNativeWebView")
            addJavascriptInterface(NativeKeyboardBridge(), "MotherlandAndroidKeyboard")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    return false
                }
            }
            webChromeClient = WebChromeClient()
            loadUrl(motherlandUrl)
        }

        CookieManager.getInstance().setAcceptThirdPartyCookies(mainWebView, true)
        rootLayout.addView(mainWebView)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val sub = overlayWebView
                if (overlayContainer != null && sub != null) {
                    if (sub.canGoBack()) {
                        sub.goBack()
                    } else {
                        closeOverlayBrowser()
                    }
                    return
                }
                if (mainWebView.canGoBack()) {
                    mainWebView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(wv: WebView) {
        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            useWideViewPort = true
            loadWithOverviewMode = true
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = userAgentString.replace("; wv", "")
        }
    }

    private fun openOverlayBrowser(rawUrl: String) {
        val parsed = Uri.parse(rawUrl)
        val scheme = parsed.scheme?.lowercase() ?: return
        if (scheme != "http" && scheme != "https") return

        runOnUiThread {
            closeOverlayBrowser()

            val container = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundColor(Color.parseColor("#080B12"))
                layoutParams = FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            }

            val topBar = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(Color.parseColor("#0D111A"))
                setPadding(24, 18, 24, 18)
            }

            val titleView = TextView(this).apply {
                text = parsed.host ?: rawUrl
                setTextColor(Color.WHITE)
                textSize = 14f
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            }

            val closeBtn = Button(this).apply {
                text = "✕ বন্ধ করুন"
                setTextColor(Color.BLACK)
                setBackgroundColor(Color.parseColor("#FBBF24"))
                setOnClickListener { closeOverlayBrowser() }
            }

            topBar.addView(titleView)
            topBar.addView(closeBtn)

            val subWebView = WebView(this).apply {
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    0,
                    1f
                )
                configureWebView(this)
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                        val nextScheme = request?.url?.scheme?.lowercase()
                        return nextScheme != "http" && nextScheme != "https"
                    }
                }
                webChromeClient = WebChromeClient()
                loadUrl(rawUrl)
            }

            CookieManager.getInstance().setAcceptThirdPartyCookies(subWebView, true)

            container.addView(topBar)
            container.addView(subWebView)
            rootLayout.addView(container)

            overlayContainer = container
            overlayWebView = subWebView
        }
    }

    private fun closeOverlayBrowser() {
        overlayWebView?.apply {
            stopLoading()
            destroy()
        }
        overlayContainer?.let { rootLayout.removeView(it) }
        overlayWebView = null
        overlayContainer = null
    }

    inner class NativeBrowserBridge {
        @JavascriptInterface
        fun openInApp(url: String) {
            openOverlayBrowser(url)
        }
    }

    inner class NativeKeyboardBridge {
        @JavascriptInterface
        fun isNativeHost(): Boolean = true

        @JavascriptInterface
        fun isImeEnabled(): Boolean {
            return try {
                val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    ?: return false
                val targetService = ComponentName(
                    this@MainActivity,
                    MotherlandKeyboardService::class.java
                ).flattenToShortString()
                imm.enabledInputMethodList.any {
                    it.id.contains(packageName) || it.id == targetService
                }
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun isImeSelected(): Boolean {
            return try {
                val defaultIme = Settings.Secure.getString(
                    contentResolver,
                    Settings.Secure.DEFAULT_INPUT_METHOD
                ) ?: ""
                defaultIme.contains(packageName)
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun openInputMethodSettings() {
            runOnUiThread {
                try {
                    val intent = Intent(Settings.ACTION_INPUT_METHOD_SETTINGS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(intent)
                } catch (_: Exception) {
                    // Ignore if settings activity unavailable
                }
            }
        }

        @JavascriptInterface
        fun showInputMethodPicker() {
            runOnUiThread {
                try {
                    val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    imm?.showInputMethodPicker()
                } catch (_: Exception) {
                    // Ignore if picker unavailable
                }
            }
        }

        @JavascriptInterface
        fun syncKeyboardPrefs(prefsJson: String) {
            if (prefsJson.length > 8192) return
            try {
                getSharedPreferences(
                    MotherlandKeyboardService.PREFS_NAME,
                    Context.MODE_PRIVATE
                ).edit().putString(MotherlandKeyboardService.KEY_PREFS_JSON, prefsJson).apply()
            } catch (_: Exception) {
                // Ignore storage failure
            }
        }

        @JavascriptInterface
        fun hideSystemKeyboard() {
            runOnUiThread {
                try {
                    val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    imm?.hideSoftInputFromWindow(mainWebView.windowToken, 0)
                } catch (_: Exception) {
                    // Ignore if window token unavailable
                }
            }
        }
    }
}
