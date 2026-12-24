# Phase 7: Distribution record

**Status:** Ready for planning
**Mode:** Autonomous

<domain>
Build a signed Android release candidate, keep ADB as the default documented installation, and record the separate limited-distribution and Play decisions.
</domain>

<decisions>
- Build release from the final source. Use Android SDK apksigner with both v2 and v3, verify the APK, and provide its SHA-256 and signer fingerprint.
- Keep signing material outside the repository. If no established signing identity is available, create a local test release signing identity and label the artifact accordingly.
- Use the explicit serial and signed APK path with the existing ADB installer. Document the Restricted Settings tap where prompted and how to restore reverse forwarding after a restart.
- Link to the current limited-distribution cap and record the planning-time observation. Separate Android developer verification regions from the Play Protect pilot markets.
- Keep the autonomous APK off Google Play. Prepare the local release artifact for GitHub Releases and record the missing verified-developer account if it cannot be created.
</decisions>
