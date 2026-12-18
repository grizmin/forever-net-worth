FROM node:22-alpine
WORKDIR /app

# Your Google tag ID
ARG GA_ID=GTM-W2M7S6ZK

COPY server.js ./
COPY public ./public
RUN sed -i "s/GA_TAG_ID/${GA_ID}/g" public/*.html

ENV PORT=8080
EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
CMD ["node", "server.js"]
