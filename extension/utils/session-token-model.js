globalThis.FsbSessionModel = {
  "version": 1,
  "features": [
    "read",
    "script",
    "action",
    "request_bytes",
    "result_bytes",
    "active_seconds"
  ],
  "coefficients": {
    "pooled": [
      14.524048474827877,
      0.2815385876287239,
      0.2659456956732532,
      0.30690251938943036,
      -0.010587100760662022,
      0.005682316203489905,
      0.10755455817356571
    ],
    "Claude": [
      14.084934462980355,
      0.10629135346439422,
      0.3138438329299483,
      0.5142616681372953,
      -0.025972706973652417,
      -0.004511364057654044,
      0.1828997444257287
    ]
  },
  "range_factors": [
    0.3183947486413298,
    5.698052113193749
  ],
  "validation": {
    "tasks": 470,
    "conversations": 216,
    "split_tasks": [
      293,
      45,
      42,
      90
    ],
    "clients": {
      "Claude": 344,
      "Codex": 126
    },
    "strict_tasks": {
      "Claude": 8,
      "Codex": 1
    },
    "sparse_clients": {
      "Grok": {
        "metered_conversations_with_fsb": 2
      },
      "Cursor": {
        "conversations_with_fsb": 217,
        "with_metered_calls": 0
      }
    },
    "held_out": {
      "tasks": 90,
      "conversations": 46,
      "mean_absolute_error": 7110862,
      "aggregate_bias": 0.024934015541767413,
      "range_coverage": 0.8111111111111111
    },
    "per_call_baseline": {
      "tasks": 90,
      "conversations": 46,
      "mean_absolute_error": 8371673,
      "aggregate_bias": 0.2532878492976963,
      "range_coverage": 0.8888888888888888
    }
  }
};
