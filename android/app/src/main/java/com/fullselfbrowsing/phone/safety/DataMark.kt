package com.fullselfbrowsing.phone.safety

object DataMark {
    const val PREFIX = "<<untrusted-content>>"
    const val SUFFIX = "<</untrusted-content>>"

    fun neutralize(text: String): String = text.replace(SUFFIX, "<< /untrusted-content >>")

    fun wrap(text: String): String = PREFIX + neutralize(text) + SUFFIX
}
