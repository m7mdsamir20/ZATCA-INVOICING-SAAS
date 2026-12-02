# ZATCA E-Invoicing SDK (official Java CLI) — the final judge of our XML, hash, signature and QR.
# The SDK itself is not in git: download it from https://sandbox.zatca.gov.sa/downloadSDK
# ("SDK Java 11") and unzip it into docker/zatca-sdk/download/extracted/ (see README.md here).
# The SDK requires Java >= 11 and < 15 (secp256k1 support).
FROM eclipse-temurin:11-jre-jammy

ARG SDK_DIR=zatca-einvoicing-sdk-Java-238-R3.4.8
ARG SDK_VERSION=238-R3.4.8

COPY download/extracted/${SDK_DIR} /opt/zatca-sdk

# The SDK reads its paths from SDK_CONFIG. Written here with absolute paths (its install.sh edits
# shell profiles and assumes a lowercase "schematrons" folder that does not exist on Linux).
RUN printf '%s\n' \
  '{' \
  '"xsdPath": "/opt/zatca-sdk/Data/Schemas/xsds/UBL2.1/xsd/maindoc/UBL-Invoice-2.1.xsd",' \
  '"enSchematron": "/opt/zatca-sdk/Data/Rules/Schematrons/CEN-EN16931-UBL.xsl",' \
  '"zatcaSchematron": "/opt/zatca-sdk/Data/Rules/Schematrons/20210819_ZATCA_E-invoice_Validation_Rules.xsl",' \
  '"certPath": "/opt/zatca-sdk/Data/Certificates/cert.pem",' \
  '"privateKeyPath": "/opt/zatca-sdk/Data/Certificates/ec-secp256k1-priv-key.pem",' \
  '"pihPath": "/opt/zatca-sdk/Data/PIH/pih.txt",' \
  '"inputPath": "/opt/zatca-sdk/Data/Input",' \
  '"usagePathFile": "/opt/zatca-sdk/Configuration/usage.txt"' \
  '}' > /opt/zatca-sdk/Configuration/config.json \
 && printf '%s\n' '#!/bin/sh' \
  "exec java -Djdk.module.illegalAccess=deny -Djdk.sunec.disableNative=false -jar /opt/zatca-sdk/Apps/zatca-einvoicing-sdk-${SDK_VERSION}.jar --globalVersion ${SDK_VERSION} \"\$@\"" \
  > /usr/local/bin/fatoora \
 && chmod +x /usr/local/bin/fatoora \
 && useradd --create-home --uid 10001 sdk \
 && mkdir /work && chown sdk /work

ENV FATOORA_HOME=/opt/zatca-sdk/Apps \
    SDK_CONFIG=/opt/zatca-sdk/Configuration/config.json

# Files to check are mounted at /work. No network is needed (run with --network none).
USER sdk
WORKDIR /work
ENTRYPOINT ["fatoora"]
CMD ["-help"]
