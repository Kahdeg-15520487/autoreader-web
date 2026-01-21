# Novel Reader - Auto-Translation

A microservices-based novel reader that crawls novels and auto-translates them using LLM APIs.

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│                     Frontend                              │
│  ┌─────────────────┐  ┌─────────────────────────────┐    │
│  │ Reader UI (/)   │  │ Admin Panel (/admin) [Auth0]│    │
│  └────────┬────────┘  └──────────────┬──────────────┘    │
└───────────┼──────────────────────────┼───────────────────┘
            │                          │
            ▼                          ▼
┌─────────────────────────────────────────────────────────┐
│              API Gateway (:3000)                         │
└──────────────────────────┬──────────────────────────────┘
                           │
    ┌──────────────────────┼──────────────────────┐
    │                      │                      │
    ▼                      ▼                      ▼
┌─────────┐         ┌──────────────┐       ┌────────────┐
│ Crawler │◄───────►│    Redis     │◄─────►│ Translator │
│ Service │         │  (BullMQ)    │       │  Service   │
└─────────┘         └──────────────┘       └─────┬──────┘
    │                                            │
    │                                            ▼
    │                                     ┌────────────┐
    │                                     │LLM Adapter │──► LLM APIs
    │                                     └────────────┘
    │                                            │
    └────────────────┬───────────────────────────┘
                     ▼
              ┌──────────────┐
              │  PostgreSQL  │
              │  (External)  │
              └──────────────┘
```

## Quick Start

### Prerequisites
- Node.js 20+
- Docker & Docker Compose
- PostgreSQL database (external)
- Redis (included in docker-compose)

### Development

```bash
# Install dependencies
npm install

# Copy environment file
cp .env.example .env
# Edit .env with your settings

# Start development (all services)
npm run dev:all
```

### Docker Compose

```bash
# Configure environment
cp .env.example .env
# Edit .env with DATABASE_URL and AUTH0 settings

# Start all services
docker-compose up --build

# Scale workers
docker-compose up --scale crawler=3 --scale translator=5
```

### Kubernetes (Helm)

```bash
# Install
helm install novel-reader ./helm \
  --set database.url="postgresql://..." \
  --set auth0.domain="your-tenant.auth0.com" \
  --set auth0.backendClientId="..." \
  --set auth0.backendClientSecret="..."
```

## Services

| Service | Port | Description |
|---------|------|-------------|
| **Gateway** | 3000 | API + Frontend |
| **Admin** | 3001 | Admin API |
| **Crawler** | - | Background worker |
| **Translator** | - | Background worker |
| **LLM Adapter** | 3004 | LLM provider abstraction |

## Configuration

See `.env.example` for all environment variables.

### LLM Providers

Configure LLM providers in the Admin Panel → LLM Providers:

- **DeepSeek**: `https://api.deepseek.com` + `deepseek-chat`
- **OpenAI**: `https://api.openai.com` + `gpt-4o`
- **Local (Ollama)**: `http://localhost:11434` + `llama3`

## License

MIT
