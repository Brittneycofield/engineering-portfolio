# Mercury OS — Systems verification

**Scope:** Virtual preview testing; physical installation not validated.

Two boot images were evaluated in QEMU using writable 96 MiB virtual test disks. The full disk fingerprints matched before and after both sessions. A secure firmware profile rejected an unsigned native image, as intended for that policy.

**Engineering solution:** Establish separate release gates for virtual boot, disk integrity, signed boot and recovery. A successful preview is not proof that physical installation or rollback is safe.

**Documented result:** Both virtual previews booted without detected disk changes. Physical installation remains gated on recovery evidence.
