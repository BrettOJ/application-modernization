'use strict';

// Every builder receives only the selected service directory. The default
// command is an exec-form JSON array, never an interpolated shell fragment.
const ignore = [
  '.git', '**/.git', '**/.github', '**/.env*', '**/.npmrc', '**/.pypirc',
  '**/.netrc', '**/NuGet.Config', '**/nuget.config', '**/settings.xml',
  '**/.ssh', '**/.aws', '**/.azure', '**/.kube', '**/.docker', '**/secrets',
  '**/*.pem', '**/*.key', '**/*.pfx', '**/*.p12', '**/*.kubeconfig',
  '**/Dockerfile', '**/Dockerfile.dockerignore', '**/.dockerignore', '**/node_modules', '**/.venv', '**/__pycache__', '**/target', '**/bin/Debug',
  '**/bin/Release', '**/obj', '**/coverage', '**/out', '**/modernize.json'
].join('\n') + '\n';

function dockerfile(profile, port, command) {
  const layers = [];
  let start;
  switch (profile.runtime) {
    case 'node': {
      start = ['npm', 'start'];
      const direct = command?.[0] === 'node' || command?.[0] === '/usr/local/bin/node';
      layers.push(
        'FROM node:' + profile.version + '-bookworm-slim AS node-base',
        'FROM node-base AS build',
        'WORKDIR /app', 'COPY . .', 'RUN npm ci',
        'RUN npm run build --if-present && npm prune --omit=dev'
      );
      if (direct) {
        // Match the builder's libc and architecture. Take Node from the untouched base
        // so npm and its bundled dependencies never enter the runtime layers.
        layers.push(
          'FROM debian:bookworm-slim AS runtime',
          'RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libatomic1 libstdc++6 && rm -rf /var/lib/apt/lists/*',
          'COPY --from=node-base /usr/local/bin/node /usr/local/bin/node'
        );
      } else {
        // npm start, npx and custom launchers can rely on the original runtime tools.
        layers.push('FROM node-base AS runtime');
      }
      layers.push(
        'WORKDIR /app', 'ENV NODE_ENV=production',
        'COPY --from=build --chown=10001:10001 /app/ ./'
      );
      break;
    }
    case 'python':
      layers.push(
        'FROM python:3.12-slim-bookworm AS build', 'WORKDIR /app', 'COPY . .',
        'RUN python -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt',
        'FROM python:3.12-slim-bookworm', 'WORKDIR /app',
        'ENV PATH="/opt/venv/bin:$PATH" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1',
        'COPY --from=build /opt/venv /opt/venv', 'COPY --chown=10001:10001 . .'
      );
      start = ['python', profile.entry];
      break;
    case 'dotnet':
      layers.push(
        'FROM mcr.microsoft.com/dotnet/sdk:' + profile.version + ' AS build',
        'WORKDIR /src', 'COPY . .',
        'RUN dotnet publish "' + profile.project + '" -c Release -o /publish --no-self-contained /p:UseAppHost=false',
        'FROM mcr.microsoft.com/dotnet/aspnet:' + profile.version,
        'WORKDIR /app', 'ENV ASPNETCORE_URLS=http://+:' + port,
        'COPY --from=build --chown=10001:10001 /publish/ ./'
      );
      start = ['dotnet', profile.assembly + '.dll'];
      break;
    case 'java':
      layers.push(
        'FROM maven:3.9-eclipse-temurin-' + profile.version + ' AS build',
        'WORKDIR /src', 'COPY . .',
        'RUN mvn --batch-mode verify && test "$(find target -maxdepth 1 -type f -name \'*.jar\' | wc -l)" -eq 1 && cp target/*.jar /app.jar',
        'FROM eclipse-temurin:' + profile.version + '-jre',
        'WORKDIR /app', 'ENV SERVER_PORT=' + port,
        'COPY --from=build --chown=10001:10001 /app.jar ./app.jar'
      );
      start = ['java', '-jar', '/app/app.jar'];
      break;
    default:
      throw new Error('No reviewed recipe for that runtime');
  }
  layers.push('ENV PORT=' + port + ' HOME=/tmp', 'USER 10001:10001',
    'EXPOSE ' + port, 'CMD ' + JSON.stringify(command || start));
  return layers.join('\n') + '\n';
}

module.exports = { dockerfile, ignore };
