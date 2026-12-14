{ pkgs, ... }:

{
  languages.javascript = {
    enable = true;
    # Node version used for local tooling (the Docker images run on Bun).
    package = pkgs.nodejs_22;
    # Bun comes from the pinned nixpkgs (devenv.lock). CI and the Dockerfile follow
    # "packageManager" in package.json; enterShell warns when the two drift apart.
    bun.enable = true;
    corepack.enable = true;
  };

  services.postgres = {
    enable = true;
    # Same major version as CI and docker-compose.yaml. A data directory created
    # by another major version will not start: see "Local PostgreSQL" in README.md.
    package = pkgs.postgresql_16;
    initialDatabases = [{
      name = "tts";
      user = "tts";
      pass = "tts";
    }];
  };

  env = {
    PGUSER = "tts";
  };

  enterShell = ''
    # Postgres listens on a unix socket here, so this overrides the TCP default
    # DATABASE_URL from apps/backend/.env.schema (the Docker Compose database).
    export DATABASE_URL="postgresql://tts:tts@localhost/tts?host=$PGHOST&port=$PGPORT"

    expected_bun=$(sed -n 's/.*"packageManager": "bun@\([^"]*\)".*/\1/p' "$DEVENV_ROOT/package.json")
    if [ -n "$expected_bun" ] && [ "$(bun --version)" != "$expected_bun" ]; then
      echo "warning: bun $(bun --version) does not match packageManager bun@$expected_bun (CI and Docker use $expected_bun); run 'devenv update'" >&2
    fi
  '';
}
