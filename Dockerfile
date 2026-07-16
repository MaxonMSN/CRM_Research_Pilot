FROM golang:1.22-alpine AS build
WORKDIR /src
COPY go.mod ./
COPY main.go ./
COPY engine ./engine
COPY ai ./ai
COPY web ./web
COPY data ./data
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/launchpilot .

FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /
COPY --from=build /out/launchpilot /launchpilot
ENV PORT=7860
EXPOSE 7860
USER nonroot:nonroot
ENTRYPOINT ["/launchpilot"]
