---
tags: [devops, kubernetes, containers, orchestration]
---

# Kubernetes

Kubernetes (K8s) is an open-source container orchestration platform.

## Core Concepts

- Pods
- Services
- Deployments
- ConfigMaps
- Secrets

## Deployments

Deployments manage ReplicaSets and provide declarative updates.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: example
spec:
  replicas: 3
  template:
    spec:
      containers:
      - name: app
        image: nginx
```

## GitOps Integration

Kubernetes works great with:
- [[GitOps]] principles
- [[FluxCD]] for automation
- [[ArgoCD]] for CD

## Related

Uses concepts from [[Programming/Patterns]].

#k8s #containers #cloud-native
