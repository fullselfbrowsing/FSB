package com.fullselfbrowsing.phone.shell

import com.fullselfbrowsing.phone.R
import com.fullselfbrowsing.phone.vault.CardField

/**
 * The approval sheet and Share a reply. The safety supervisor names an approval in English, which the audit and the
 * agent's own answers may repeat; the sheet says it in the app's language.
 */
internal object ApprovalCopy {
    /** Every sentence the supervisor opens an approval with (`SafetySupervisor.check`). */
    private val said = mapOf(
        "Send this message?" to R.string.approval_send,
        "Approve this purchase?" to R.string.approval_purchase,
        "Approve this deletion?" to R.string.approval_delete,
        "Allow this account change?" to R.string.approval_account,
        "Allow this installation?" to R.string.approval_install,
        "Allow this install, update or uninstall?" to R.string.approval_install_screen,
        "Allow this permission change?" to R.string.approval_permission,
        "Review the requested action on your phone." to R.string.approval_review,
    )

    val CARD_BODY: String get() = words(R.string.approval_card_body)
    val WAITING: String get() = words(R.string.approval_waiting)
    val DECLINE: String get() = words(R.string.approval_decline)

    /** What is asked: the supervisor's question, or a plain one where [details] is not a question. */
    fun title(payment: Boolean, details: String?): String = when {
        payment -> words(R.string.approval_card)
        details?.endsWith("?") == true -> details(details)
        else -> words(R.string.approval_other)
    }

    /** The supervisor's sentence in the app's language. A card's name or a message to send is shown as it is. */
    fun details(details: String): String = said[details]?.let { words(it) } ?: details

    fun confirm(payment: Boolean, details: String?): String = when {
        payment -> words(R.string.approval_do_card)
        details == "Send this message?" -> words(R.string.approval_do_send)
        else -> words(R.string.approval_allow)
    }

    /** A card fill's details: the card, then the other fields it fills. */
    fun cardAlso(card: String, fields: List<CardField>): String =
        words(R.string.approval_card_also, card, fields.joinToString(words(R.string.common_list_comma)) { field(it) })

    private fun field(field: CardField): String = words(when (field) {
        CardField.Expiry -> R.string.approval_field_expiry
        CardField.Cvv -> R.string.approval_field_cvv
        CardField.Holder -> R.string.approval_field_holder
        CardField.BillingName -> R.string.approval_field_billing_name
        CardField.BillingLine1 -> R.string.approval_field_line1
        CardField.BillingLine2 -> R.string.approval_field_line2
        CardField.BillingCity -> R.string.approval_field_city
        CardField.BillingState -> R.string.approval_field_state
        CardField.BillingPostalCode -> R.string.approval_field_postal
        CardField.BillingCountry -> R.string.approval_field_country
    })

    val REPLY_TITLE: String get() = words(R.string.reply_title)
    val REPLY_BODY: String get() = words(R.string.reply_body)
    val REPLY_SHARE: String get() = words(R.string.reply_share)

    fun replyApp(pkg: String): String = words(R.string.reply_app, pkg)

    fun replyConversation(name: String): String = words(R.string.reply_conversation, name)
}
