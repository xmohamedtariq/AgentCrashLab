FROM node:24-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers NODE_ENV=production
WORKDIR /app/webchat
COPY webchat/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && \
    ./node_modules/.bin/playwright-core install --with-deps firefox && \
    rm -rf /var/lib/apt/lists/* /root/.npm
COPY web/quality.js web/profile.js web/package.json /app/web/
COPY webchat/*.mjs webchat/demo.html ./
USER node
CMD ["node","service.mjs"]
