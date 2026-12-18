package io.github.teraraa.terastack.nfc

import org.junit.Assert.assertEquals
import org.junit.Test

class TagInspectorTest {
    @Test fun fixedNdefSelect() {
        assertEquals("00A4040007D276000085010100", selectNdefCommand().hex())
    }

    @Test fun onlyExposeStatusBytes() {
        assertEquals("9000", statusWord(byteArrayOf(1, 2, 3, 0x90.toByte(), 0)))
        assertEquals("6A82", statusWord(byteArrayOf(0x6A, 0x82.toByte())))
        assertEquals("INVALID_RESPONSE", statusWord(byteArrayOf(0)))
        assertEquals("INVALID_RESPONSE", statusWord(byteArrayOf()))
    }
}
