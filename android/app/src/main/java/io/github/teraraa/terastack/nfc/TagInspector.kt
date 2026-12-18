package io.github.teraraa.terastack.nfc

import android.nfc.NdefRecord
import android.nfc.Tag
import android.nfc.tech.*
import android.util.Base64
import com.getcapacitor.JSObject
import org.json.JSONArray
import java.io.IOException

internal fun ByteArray.hex() = joinToString("") { "%02X".format(it) }

// NFC Forum Type 4 Tag, NDEF application v2. No arbitrary commands from JavaScript.
internal fun selectNdefCommand() = byteArrayOf(0, 0xA4.toByte(), 4, 0, 7, 0xD2.toByte(), 0x76, 0, 0, 0x85.toByte(), 1, 1, 0)

internal fun statusWord(response: ByteArray) =
    if (response.size < 2) "INVALID_RESPONSE" else response.takeLast(2).toByteArray().hex()

private fun selectNdef(iso: IsoDep?, active: () -> Boolean): String {
    if (iso == null) return "NOT_ISO_DEP"
    return try {
        iso.use {
            it.connect()
            it.timeout = 2000
            if (!active()) return "STOPPED"
            statusWord(it.transceive(selectNdefCommand()))
        }
    } catch (_: IOException) {
        "IO_ERROR"
    }
}

private fun recordInfo(record: NdefRecord): JSObject {
    val payload = record.payload
    val info = JSObject().put("tnf", record.tnf.toInt()).put("id", record.id.hex())
        .put("type", String(record.type, Charsets.US_ASCII))
        .put("payload", Base64.encodeToString(payload, Base64.NO_WRAP))
    if (record.tnf == NdefRecord.TNF_WELL_KNOWN && record.type.contentEquals(NdefRecord.RTD_URI)) {
        record.toUri()?.let { info.put("uri", it.toString()) }
    }
    return info
}

internal fun inspectTag(tag: Tag, select: Boolean, active: () -> Boolean): JSObject {
    val info = JSObject()
    NfcA.get(tag)?.let {
        info.put("ATQA", it.atqa?.hex().orEmpty()).put("SAK", "%02X".format(it.sak.toInt() and 255))
    }
    NfcB.get(tag)?.let {
        info.put("Application Data", it.applicationData?.hex().orEmpty()).put("Protocol Info", it.protocolInfo?.hex().orEmpty())
    }
    NfcF.get(tag)?.let {
        info.put("System Code", it.systemCode?.hex().orEmpty()).put("PMm", it.manufacturer?.hex().orEmpty())
    }
    NfcV.get(tag)?.let {
        info.put("DSFID", "%02X".format(it.dsfId)).put("Response Flags", "%02X".format(it.responseFlags))
    }
    val iso = IsoDep.get(tag)
    iso?.let {
        it.historicalBytes?.let { data -> info.put("Historical Bytes", data.hex()) }
        it.hiLayerResponse?.let { data -> info.put("HiLayerResponse", data.hex()) }
        info.put("Max Transceive (bytes)", it.maxTransceiveLength)
        info.put("Extended APDU", it.isExtendedLengthApduSupported)
    }
    val result = JSObject().put("uid", tag.id?.hex().orEmpty())
        .put("technologies", JSONArray(tag.techList.map { it.substringAfterLast('.') })).put("info", info)
    if (select) return result.put("sw", selectNdef(iso, active))
    Ndef.get(tag)?.let {
        info.put("NDEF Type", it.type).put("NDEF Capacity (bytes)", it.maxSize)
        val records = it.cachedNdefMessage?.records ?: return@let
        result.put("count", records.size)
        result.put("records", JSONArray(records.take(32).map(::recordInfo)))
    }
    return result
}
