package com.tradereply.mobile

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class TextArgument {
    lateinit var text: String
}

@TauriPlugin
class PlatformPlugin(private val activity: Activity) : Plugin(activity) {
    private val aliasName = "trade_reply_api_keys_v1"
    private val keyStoreProvider = "AndroidKeyStore"
    private val cipherName = "AES/GCM/NoPadding"
    private val ivSize = 12

    @Synchronized
    private fun storageKey(allowCreate: Boolean): SecretKey {
        val store = KeyStore.getInstance(keyStoreProvider).apply { load(null) }
        (store.getKey(aliasName, null) as? SecretKey)?.let { return it }
        check(allowCreate)
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, keyStoreProvider)
        generator.init(
            KeyGenParameterSpec.Builder(
                aliasName,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }

    @Command
    fun encryptKey(invoke: Invoke) {
        try {
            val text = invoke.parseArgs(TextArgument::class.java).text
            val cipher = Cipher.getInstance(cipherName)
            cipher.init(Cipher.ENCRYPT_MODE, storageKey(allowCreate = true))
            check(cipher.iv.size == ivSize)
            val blob = byteArrayOf(1) + cipher.iv + cipher.doFinal(text.toByteArray(Charsets.UTF_8))
            resolveText(invoke, Base64.encodeToString(blob, Base64.NO_WRAP))
        } catch (_: Exception) {
            invoke.reject("Android Keystore could not encrypt the API key")
        }
    }

    @Command
    fun decryptKey(invoke: Invoke) {
        try {
            val text = invoke.parseArgs(TextArgument::class.java).text
            val blob = Base64.decode(text, Base64.NO_WRAP)
            val ciphertextOffset = 1 + ivSize
            require(blob.size >= ciphertextOffset + 16 && blob[0] == 1.toByte())
            val iv = blob.copyOfRange(1, ciphertextOffset)
            val cipher = Cipher.getInstance(cipherName)
            cipher.init(Cipher.DECRYPT_MODE, storageKey(allowCreate = false), GCMParameterSpec(128, iv))
            resolveText(
                invoke,
                cipher.doFinal(blob, ciphertextOffset, blob.size - ciphertextOffset).toString(Charsets.UTF_8)
            )
        } catch (_: Exception) {
            invoke.reject("Android Keystore could not decrypt the API key")
        }
    }

    @Command
    fun writeClipboard(invoke: Invoke) {
        try {
            val text = invoke.parseArgs(TextArgument::class.java).text
            clipboard().setPrimaryClip(ClipData.newPlainText("Trade Reply", text))
            invoke.resolve(JSObject())
        } catch (_: Exception) {
            invoke.reject("Could not write to the Android clipboard")
        }
    }

    @Command
    fun readClipboard(invoke: Invoke) {
        try {
            val clip = clipboard().primaryClip
            val text = if (clip != null && clip.itemCount > 0) {
                clip.getItemAt(0).coerceToText(activity)?.toString().orEmpty()
            } else {
                ""
            }
            resolveText(invoke, text)
        } catch (_: Exception) {
            invoke.reject("Could not read from the Android clipboard")
        }
    }

    @Command
    fun backgroundApp(invoke: Invoke) {
        activity.runOnUiThread {
            if (activity.moveTaskToBack(true)) invoke.resolve(JSObject())
            else invoke.reject("Could not move the Android task to the background")
        }
    }

    @Command
    fun openExternal(invoke: Invoke) {
        try {
            val uri = Uri.parse(invoke.parseArgs(TextArgument::class.java).text)
            require(uri.scheme == "https" && !uri.host.isNullOrBlank())
            activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
            invoke.resolve(JSObject())
        } catch (_: Exception) {
            invoke.reject("No browser could open this address")
        }
    }

    private fun clipboard(): ClipboardManager =
        activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager

    private fun resolveText(invoke: Invoke, text: String) {
        invoke.resolve(JSObject().apply { put("text", text) })
    }
}
