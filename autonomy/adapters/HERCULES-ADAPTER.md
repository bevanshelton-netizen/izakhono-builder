# Retired external Builder adapter

This file is retained only as migration history.

**Hercules is not an IZAKHONO execution dependency and must not be selected for new work.** IZAKHONO-native Builder is the sole built-in Builder provider. The active adapter is `autonomy/builder-adapter.mjs`, which calls `autonomy/native-builder.mjs`.

No new Hercules credentials, credits, OAuth flows or hosted Builder dependencies may be added to the IZAKHONO control plane. Legacy settings are ignored. See `autonomy/BUILDER-CONTRACT.md` for the active contract.
