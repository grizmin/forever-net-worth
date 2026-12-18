FROM node:22-alpine
WORKDIR /app

# Your Google tag ID
ARG GA_ID=GTM-W2M7S6ZK

COPY server.js VERSION ./
COPY public ./public
RUN sed -i -e "s/GA_TAG_ID/${GA_ID}/g" -e "s/APP_VERSION/$(cat VERSION)/g" public/*.html

ENV PORT=8080
# one reverse proxy in front (the live site); set to 0 when the container is reached directly
ENV TRUST_PROXY=1
EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
CMD ["node", "server.js"]
