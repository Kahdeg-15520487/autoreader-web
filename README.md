# Novel Reader - Auto-Translation

A microservices-based novel reader that intelligently scrapes novels using LLM-powered CSS selector detection and auto-translates content.

## Features

- 🤖 **LLM-Powered Scraping** - Scout service uses LLM to analyze website HTML and extract CSS selectors
- 📖 **Paginated Chapter Lists** - Handles paginated, load-more, and simple chapter lists
- 🌐 **Multi-Provider LLM** - Supports DeepSeek, OpenAI, Anthropic, and local models
- 🔐 **Auth0 Authentication** - Protected admin panel with JWT validation
- 📱 **Responsive UI** - Mobile-friendly reader with collapsible sidebar
- ⚡ **Stealth Browser** - Puppeteer with stealth plugin for anti-detection

## Architecture

```
                           ┌──────────────┐
                           │   Frontend   │
                           │ Reader/Admin │
                           └──────┬───────┘
                                  │
                           ┌──────▼───────┐
                           │   Gateway    │◄──── Auth0 JWT
                           │    :3000     │
                           └──────┬───────┘
                                  │
      ┌───────────────────────────┼───────────────────────────┐
      │                           │                           │
┌─────▼─────┐            ┌───────▼──────┐            ┌───────▼───────┐
│   Scout   │───────────►│    Redis     │◄───────────│   Crawler     │
│ (LLM HTML │            │   (BullMQ)   │            │  (Puppeteer)  │
│ Analysis) │            └───────┬──────┘            └───────────────┘
└─────┬─────┘                    │
      │                    ┌─────▼──────┐
      │                    │ Translator │
      │                    └─────┬──────┘
      │                          │
      │                    ┌─────▼──────┐
      └───────────────────►│LLM Adapter │──► DeepSeek/OpenAI/Anthropic
                           │  (Generic) │
                           └─────┬──────┘
                                 │
                           ┌─────▼──────┐
                           │ PostgreSQL │
                           └────────────┘
```

## Services

| Service | Port | Description |
|---------|------|-------------|
| **Gateway** | 3000 | API + Frontend + Auth0 JWT validation |
| **Scout** | - | LLM-powered HTML analysis, CSS selector extraction |
| **Crawler** | - | Puppeteer-based scraping with rate limiting |
| **Translator** | - | Translation with configurable chunk size |
| **LLM Adapter** | 3004 | Generic `/api/complete` endpoint |
| **Admin** | 3001 | Admin API for settings and jobs |

## Quick Start

### Prerequisites
- Docker & Docker Compose
- LLM API key (DeepSeek, OpenAI, etc.)

### Run with Docker

```bash
# Configure environment
cp .env.example .env
# Edit .env with your settings

# Start all services
docker compose up --build -d

# View logs
docker compose logs -f

# Scale workers
docker compose up --scale crawler=3 --scale translator=5 -d
```

### Access

- **Reader**: http://localhost:3000
- **Admin**: http://localhost:3000/admin

## Job Flow

1. **Add Novel URL** → Gateway queues Scout job
2. **Scout Analyzes** → Fetches page with Puppeteer, sends HTML to LLM
3. **LLM Returns Selectors** → Scout saves blueprint to DB, queues Crawl
4. **Crawler Extracts** → Uses blueprint selectors, handles pagination
5. **Chapters Queued** → Translator processes with LLM
6. **Ready to Read** → Translated content available

## Configuration

### Environment Variables

```env
DATABASE_URL=postgresql://user:pass@host:5432/db
REDIS_URL=redis://localhost:6379
AUTH0_DOMAIN=your-tenant.auth0.com
AUTH0_FRONTEND_CLIENT_ID=xxx
AUTH0_API_AUDIENCE=https://your-api
CRAWL_DELAY_MS=3000
```

### Admin Settings

- **Default Target Language** - Language for translations
- **Translation Chunk Size** - Characters per LLM request (default: 4000)

### LLM Providers

Configure in Admin Panel:
- **DeepSeek**: `https://api.deepseek.com` + `deepseek-chat`
- **OpenAI**: `https://api.openai.com` + `gpt-4o`
- **Anthropic**: `https://api.anthropic.com` + `claude-3-sonnet-20240229`
- **Local**: `http://localhost:11434` + `llama3`

## Tech Stack

- **Backend**: Node.js, Express, TypeScript
- **Scraping**: Puppeteer + puppeteer-extra-plugin-stealth
- **Queue**: BullMQ + Redis
- **Database**: PostgreSQL
- **Auth**: Auth0 (SPA + JWT)
- **Frontend**: Vanilla HTML/CSS/JS

## License

MIT
