# Puts the signing key and Firebase's file where the build looks for them, and
# says which of the values in GitHub is wrong, without showing any of them.
#
#   KEY=... GOOGLE_SERVICES=... ORBIT_KEYSTORE_PASSWORD=... \
#     ORBIT_KEYSTORE=<file> ORBIT_GOOGLE_SERVICES=<file> bash mobile/scripts/release-secrets.sh
stop() {
  echo "::error::$1 Veja o BUILD.md."
  exit 1
}

for name in KEY ORBIT_KEYSTORE_PASSWORD GOOGLE_SERVICES; do
  [ -n "${!name}" ] || stop "Falta ${name/#KEY/ORBIT_KEYSTORE} no ambiente publicacao do GitHub."
done

base64 --decode <<< "$KEY" > "$ORBIT_KEYSTORE" 2> /dev/null ||
  stop 'ORBIT_KEYSTORE não é a chave em base64.'
[ "$(head -c 1 "$ORBIT_KEYSTORE" | od -An -tx1 | tr -d ' ')" = 30 ] ||
  stop 'ORBIT_KEYSTORE não é o arquivo da chave.'
"${JAVA_HOME:+$JAVA_HOME/bin/}keytool" -list -alias orbit -keystore "$ORBIT_KEYSTORE" -storepass:env ORBIT_KEYSTORE_PASSWORD > /dev/null 2>&1 ||
  stop 'ORBIT_KEYSTORE_PASSWORD não abre a chave.'

printf '%s' "$GOOGLE_SERVICES" > "$ORBIT_GOOGLE_SERVICES"
node -e "
  const { client } = JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'));
  process.exit(client.some((c) => c.client_info.android_client_info.package_name === 'com.orbit.chat.mobile') ? 0 : 1);
" "$ORBIT_GOOGLE_SERVICES" 2> /dev/null || stop 'GOOGLE_SERVICES não é o google-services.json do Orbit.'
echo 'Os três valores servem.'
