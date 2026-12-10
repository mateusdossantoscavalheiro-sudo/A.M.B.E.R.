FROM nodered/node-red:latest

# Instala o FlowFuse Dashboard 2.0 (SCADA/IHM moderno) na base da imagem
# Mantendo /data livre para persistir flows.json e edições do usuário no host
RUN npm install --unsafe-perm --no-update-notifier --no-fund --omit=dev \
    @flowfuse/node-red-dashboard
