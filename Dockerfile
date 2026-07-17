# SnapDeploy / Docker PaaS — Go 1.22 (platform-supported), listens on $PORT or 7860
FROM golang:1.22-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY main.go ./
COPY engine ./engine
COPY ai ./ai
COPY export ./export
COPY web ./web
COPY data ./data
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/launchpilot .

# Alpine runtime: simple pull path, TLS certs for Gemini HTTPS
FROM alpine:3.20
RUN apk add --no-cache ca-certificates
WORKDIR /
COPY --from=build /out/launchpilot /launchpilot
ENV PORT=7860
EXPOSE 7860
ENTRYPOINT ["/launchpilot"]
