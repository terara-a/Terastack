package io.github.teraraa.terastack.nfc

import android.nfc.NfcAdapter
import android.nfc.NfcManager
import android.os.Handler
import android.os.Looper
import androidx.lifecycle.Lifecycle
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.atomic.AtomicBoolean

@CapacitorPlugin(name = "NfcReader")
class NfcReaderPlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())
    private val adapter get() = context.getSystemService(NfcManager::class.java)?.defaultAdapter
    @Volatile private var pending: PluginCall? = null
    private val timeout = Runnable { finish("TIMEOUT") }

    @PluginMethod
    fun status(call: PluginCall) {
        val reader = adapter
        call.resolve(JSObject().put("available", reader != null).put("enabled", reader?.isEnabled == true))
    }

    @PluginMethod
    fun scan(call: PluginCall) {
        main.post {
            val reader = adapter
            val mode = call.getString("mode")
            val error = when {
                pending != null -> "BUSY"
                !activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) -> "BACKGROUND"
                reader == null -> "NO_NFC"
                !reader.isEnabled -> "DISABLED"
                mode !in listOf("inspect", "selectNdef") -> "INVALID_MODE"
                else -> null
            }
            if (error != null || reader == null) {
                call.reject(error ?: "NO_NFC", error ?: "NO_NFC")
                return@post
            }
            pending = call
            val claimed = AtomicBoolean()
            val select = mode == "selectNdef"
            val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or
                NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V or
                (if (select) NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK else 0)
            try {
                reader.enableReaderMode(activity, { tag ->
                    // ReaderCallback runs off the UI thread. Claim just the first tag.
                    if (pending === call && claimed.compareAndSet(false, true)) {
                        val result = runCatching { inspectTag(tag, select) { pending === call } }.getOrNull()
                        main.post {
                            if (pending === call) finish("READ_FAILED", result)
                        }
                    }
                }, flags, null)
                main.postDelayed(timeout, 30000)
            } catch (_: RuntimeException) {
                finish("START_FAILED")
            }
        }
    }

    // All state transitions run on the main thread, including lifecycle callbacks.
    private fun finish(code: String, result: JSObject? = null) {
        val call = pending ?: return
        pending = null
        main.removeCallbacks(timeout)
        runCatching { adapter?.disableReaderMode(activity) }
        if (result == null) call.reject(code, code) else call.resolve(result)
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        main.post {
            finish("STOPPED")
            call.resolve()
        }
    }

    override fun handleOnPause() = finish("BACKGROUND")
    override fun handleOnDestroy() = finish("STOPPED")
}
