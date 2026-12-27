package com.fullselfbrowsing.phone.voice

import org.json.JSONObject

/** What one request to OpenRouter took, as its reply says: the tokens, and what was billed, in USD. */
internal data class Used(val input: Int = 0, val output: Int = 0, val usd: Double = 0.0) {
    companion object {
        /**
         * The price in the `usage` of a reply, or 0.0 where it names none. When the owner gave OpenRouter a provider's own
         * key, `cost` is only OpenRouter's fee, and what the provider takes stands apart.
         */
        fun billed(usage: JSONObject?): Double {
            fun JSONObject.usd(name: String) = optDouble(name, 0.0).takeIf { it.isFinite() && it > 0 } ?: 0.0
            val cost = usage?.usd("cost") ?: return 0.0
            val own = usage.optJSONObject("cost_details")?.takeIf { usage.optBoolean("is_byok") } ?: return cost
            val parts = own.usd("upstream_inference_prompt_cost") + own.usd("upstream_inference_completions_cost")
            return cost + (own.usd("upstream_inference_cost").takeIf { it > 0 } ?: parts)
        }
    }
}
