# Liquio Helm Chart Templates Organization

The `templates/` directory contains the Kubernetes manifests for the Liquio platform, organized by service categories.

## Directory Structure

### 📁 `templates/admin/`
Administration panel: `admin-api` and `admin-front`.

### 📁 `templates/cabinet/`
User cabinet: `cabinet-api` and `cabinet-front`.

### 📁 `templates/core-services/`
Platform services: `event`, `external-reader`, `filestorage`, `gateway`, `manager`, `notification`, `pdf-generator`, `persist-link`, `register`, `sign-tool` and `task`.

### 📁 `templates/frontend-services/`
The `id-front` configuration: `id-front.configmap.yaml`.

### 📁 `templates/id/`
Identity service: `id-api`, the `id-front` deployment and service, their configuration and the ID jobs.

### 📁 `templates/infrastructure/`
Bundled PostgreSQL, RabbitMQ and Redis.

### 📁 `templates/shared/`
Common templates used across all services, for example:
- `_helpers.tpl`, `_config-helpers.tpl`, `_service-helpers.tpl`, `_init-containers.tpl` - template helpers
- `init-secrets.job.yaml`, `init-secrets.rbac.yaml` - secret generation
- `ingress.yaml`, `tls-secret.yaml` - external access
- `networkpolicies.yaml`, `networkpolicy.tpl` - network policies
- `pdbs.yaml`, `_poddisruptionbudget.tpl` - disruption budgets
- `rbac.yaml`, `serviceaccount.yaml` - access rights and service accounts

## Template Guidelines

1. **Service Grouping**: Keep the deployment, service, configmap and job templates of a service in the same directory
2. **Naming Convention**: Files are named `<service>.<kind>.yaml`, for example `task.deployment.yaml`, `task.service.yaml` and `task.configmap.yaml`
3. **Labels**: All resources should use consistent labeling with `app.kubernetes.io/component` for service identification
4. **Dependencies**: Services that depend on others should use proper Helm ordering and readiness checks

## Adding New Services

When adding a new service:
1. Choose the appropriate directory based on service function
2. Create `<service>.deployment.yaml` and `<service>.service.yaml`
3. Create the configuration in `<service>.configmap.yaml`
4. Add the image tag to the `liquio.serviceTag` list in `templates/shared/_service-helpers.tpl`. It must equal the version in `components/<service>/package.json`
5. Update the main `values.yaml` with service configuration options
6. Add appropriate conditional rendering with `{{- if .Values.services.<serviceName>.enabled }}`, where `<serviceName>` is the camelCase key in `values.yaml`
