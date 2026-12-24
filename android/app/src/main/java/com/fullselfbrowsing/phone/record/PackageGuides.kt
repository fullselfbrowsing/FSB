package com.fullselfbrowsing.phone.record

internal object PackageGuides {
    val text = mapOf(
        "com.android.settings" to
            "Use Settings search to find a section by its localized label. Package permission pages and security changes need the person's approval.",
        "com.google.android.deskclock" to
            "Select Alarm, Clock, Timer, or Stopwatch from the tabs. Read existing alarms before changing one. Verify the displayed time and day after saving.",
        "com.google.android.calculator" to
            "Use the exposed keypad controls and read the result after tapping equals. Landscape can reveal scientific functions.",
        "com.google.android.calendar" to
            "Use the calendar navigation menu to switch to Schedule. Inspect the date, start time, and calendar on the edit screen before saving.",
        "com.google.android.contacts" to
            "Search by the name provided by the user. Open the contact card and disambiguate duplicate names with visible metadata before edits.",
        "com.google.android.apps.photos" to
            "Use Search or Collections to narrow results. Work from labels where available and leave image interpretation to the user when accessibility metadata is absent.",
        "com.google.android.apps.nbu.files" to
            "Use Browse and choose Downloads or a category. Examine the displayed filename and folder before opening or moving the selected file.",
        "com.google.android.apps.maps" to
            "Start from the search box. Open a result card and verify the address before reading directions. Prefer the list or card to the map canvas.",
        "com.google.android.youtube" to
            "Use Search and inspect title plus channel before opening a video. Locate playback controls by their labels.",
        "com.android.vending" to
            "Search using the app name and match the publisher on the listing. Installing an app needs on-device consent.",
        "com.google.android.keep" to
            "Use Search to find a note. Open the actual note or checklist and verify its title before any change.",
        "com.google.android.apps.messaging" to
            "Search or scroll the conversation list and open the one the user named, or use Start chat for a new one. Check the name or number at the top and the text in the compose field before tapping Send, which the person may have to approve on the phone.",
    )
}
