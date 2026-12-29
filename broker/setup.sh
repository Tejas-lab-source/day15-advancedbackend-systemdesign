#!/bin/sh
# Runs once before the broker starts: creates a random password for each user.
set -eu

if [ -f /secrets/passwords ]; then
  echo "[SETUP] Broker passwords already exist, keeping them"
  exit 0
fi

rm -f /secrets/passwords.new
touch /secrets/passwords.new
chmod 600 /secrets/passwords.new
for user in device ingest dashboard; do
  password=$(head -c 24 /dev/urandom | base64 | tr -d '/+=')
  # The broker gets only a salted hash. The plain password goes to the service that needs it.
  mosquitto_passwd -b /secrets/passwords.new "$user" "$password"
  printf '%s' "$password" > "/secrets/$user"
  chown 1000 "/secrets/$user" # uid of the "node" user in our app image
  chmod 400 "/secrets/$user"
done
chown 1883:1883 /secrets/passwords.new # uid of the "mosquitto" user

# Rename last, so a half finished setup is never mistaken for a complete one
mv /secrets/passwords.new /secrets/passwords
echo "[SETUP] Generated random broker passwords for: device, ingest, dashboard"
