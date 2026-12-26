package com.savimotors.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val io = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getSharedPreferences("savi_push", MODE_PRIVATE) }

    companion object {
        private const val SITE_URL = "https://anishindore9-hub.github.io/savi-motors/"
        private const val FILE_REQUEST = 4102
        private const val NOTIFICATION_PERMISSION_REQUEST = 4103
        const val CHANNEL_ID = "savi_updates"
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        createNotificationChannel()
        requestNotificationPermission()

        webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = false
        webView.settings.allowContentAccess = true
        webView.addJavascriptInterface(NativeBridge(), "SaviNative")
        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                installSessionWatcher()
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                }
                startActivityForResult(Intent.createChooser(intent, "फाइल निवडा"), FILE_REQUEST)
                return true
            }
        }
        setContentView(webView)
        if (savedInstanceState == null) webView.loadUrl(SITE_URL) else webView.restoreState(savedInstanceState)
        refreshFcmToken()
    }

    private fun installSessionWatcher() {
        val js = """
            (function() {
              if (window.__saviNativeWatcher) return;
              window.__saviNativeWatcher = true;
              var lastUid = '';
              setInterval(function() {
                try {
                  if (!window.firebase || !firebase.auth) return;
                  var user = firebase.auth().currentUser;
                  if (user) {
                    if (lastUid !== user.uid) lastUid = user.uid;
                    user.getIdToken().then(function(token) {
                      if (window.SaviNative) SaviNative.onSession(token, user.uid);
                    }).catch(function(){});
                  } else if (lastUid) {
                    lastUid = '';
                    if (window.SaviNative) SaviNative.onSignedOut();
                  }
                } catch (e) {}
              }, 2500);
            })();
        """.trimIndent()
        webView.evaluateJavascript(js, null)
    }

    inner class NativeBridge {
        @JavascriptInterface
        fun onSession(idToken: String, uid: String) {
            if (idToken.isBlank() || uid.isBlank()) return
            prefs.edit().putString("id_token", idToken).putString("uid", uid).apply()
            refreshFcmToken()
        }

        @JavascriptInterface
        fun onSignedOut() {
            prefs.edit().remove("id_token").remove("uid").apply()
        }
    }

    private fun refreshFcmToken() {
        FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
            prefs.edit().putString("fcm_token", token).apply()
            registerTokenIfReady()
        }
    }

    private fun registerTokenIfReady() {
        val idToken = prefs.getString("id_token", null) ?: return
        val uid = prefs.getString("uid", null) ?: return
        val fcmToken = prefs.getString("fcm_token", null) ?: return
        if (prefs.getString("registered_uid", null) == uid &&
            prefs.getString("registered_fcm_token", null) == fcmToken
        ) return
        val now = System.currentTimeMillis()
        val lastAttempt = prefs.getLong("last_registration_attempt", 0L)
        if (now - lastAttempt < 60_000L) return
        prefs.edit().putLong("last_registration_attempt", now).apply()
        io.execute {
            var connection: HttpURLConnection? = null
            try {
                val digest = MessageDigest.getInstance("SHA-256")
                    .digest(fcmToken.toByteArray(Charsets.UTF_8))
                val tokenKey = digest.joinToString("") { "%02x".format(it.toInt() and 0xff) }
                val encodedAuth = URLEncoder.encode(idToken, "UTF-8")
                val endpoint = "https://savi-motors-default-rtdb.asia-southeast1.firebasedatabase.app/" +
                    "staffWorkspace/staffData/$uid/deviceTokens/$tokenKey.json?auth=$encodedAuth"
                connection = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                    requestMethod = "PUT"
                    connectTimeout = 15000
                    readTimeout = 15000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                }
                val payload = JSONObject()
                    .put("token", fcmToken)
                    .put("platform", "android")
                    .put("updatedAt", System.currentTimeMillis())
                connection.outputStream.use {
                    it.write(payload.toString().toByteArray(Charsets.UTF_8))
                }
                val code = connection.responseCode
                if (code in 200..299) {
                    prefs.edit()
                        .putString("registered_uid", uid)
                        .putString("registered_fcm_token", fcmToken)
                        .apply()
                } else {
                    connection.errorStream?.close()
                }
            } catch (_: Exception) {
                // Registration is retried by the next signed-in session check.
            } finally {
                connection?.disconnect()
            }
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID, "SAVI MOTORS Updates", NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Admin ani Staff kamanchya notifications"
                enableVibration(true)
                setSound(
                    android.provider.Settings.System.DEFAULT_NOTIFICATION_URI,
                    android.media.AudioAttributes.Builder()
                        .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION)
                        .build()
                )
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFICATION_PERMISSION_REQUEST)
        }
    }

    @Deprecated("Legacy WebView file chooser callback")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == FILE_REQUEST) {
            val result = if (resultCode == Activity.RESULT_OK && data?.data != null) arrayOf(data.data!!) else null
            fileCallback?.onReceiveValue(result)
            fileCallback = null
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    @Deprecated("Deprecated in Android API")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        if (::webView.isInitialized) webView.destroy()
        io.shutdown()
        super.onDestroy()
    }
}
