# ZATCA E-Invoicing SDK in Docker

The official ZATCA SDK (Java CLI `fatoora`) is the final judge of every XML, hash, signature and QR
that `packages/zatca` produces. It runs only on this machine, inside a container with no network.

The SDK is **not** in git (ZATCA's licence terms, ~50 MB). Each developer downloads it once.

## Set up

1. Download **SDK Java 11** from <https://sandbox.zatca.gov.sa/downloadSDK> (accept ZATCA's terms).
   Version in use: `238-R3.4.8`.
   `zatca-einvoicing-sdk-Java-238-R3.4.8.zip`, SHA-256
   `91d079b4a6c21c8ed7fb6ec434227409537119cae8b74de34dc150f91793d1f6`.
2. Put the zip in `docker/zatca-sdk/download/` and unzip it into `docker/zatca-sdk/download/extracted/`
   (so `download/extracted/zatca-einvoicing-sdk-Java-238-R3.4.8/Apps/*.jar` exists).
3. Build the image:

   ```
   pnpm sdk:build
   ```

## Use

Mount a folder at `/work`. Always pass `--network none --hostname localhost` (the SDK looks up its own
host name; without the second flag it logs a harmless `UnknownHostException`).

```
docker run --rm --network none --hostname localhost -v "<folder>:/work" zatca-sdk:3.4.8 -validate -invoice invoice.xml
docker run --rm --network none --hostname localhost -v "<folder>:/work" zatca-sdk:3.4.8 -generateHash -invoice invoice.xml
docker run --rm --network none --hostname localhost -v "<folder>:/work" zatca-sdk:3.4.8 -qr -invoice invoice.xml
docker run --rm --network none --hostname localhost -v "<folder>:/work" zatca-sdk:3.4.8 -csr -pem -csrConfig csr.properties -privateKey key.pem -generatedCsr csr.pem [-nonprod | -sim]
```

On Git Bash for Windows prefix with `MSYS_NO_PATHCONV=1` and pass the folder as `$(cygpath -w <folder>)`.

`-sign` signs with the SDK's own **dummy** certificate and key (`Data/Certificates`). Those are public
test values: never use them outside local checks.

`packages/zatca` runs the SDK from its tests through `src/testing/sdk.ts`; the tests that need it are
skipped (with a message) when the image is missing.
