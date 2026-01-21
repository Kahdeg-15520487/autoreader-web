import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'path';
import { expressjwt, GetVerificationKey } from 'express-jwt';
import jwksRsa from 'jwks-rsa';
import { initDatabase } from '@autotranslateweb/shared';
import { novelRoutes } from './routes/novels';
import { chapterRoutes } from './routes/chapters';
import { adminRoutes } from './routes/admin';

const app = express();
const PORT = process.env.GATEWAY_PORT || 3000;

// Middleware
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(morgan('combined'));
app.use(express.json());

// JWT validation middleware for protected routes
const checkJwt = process.env.AUTH0_DOMAIN ? expressjwt({
    secret: jwksRsa.expressJwtSecret({
        cache: true,
        rateLimit: true,
        jwksRequestsPerMinute: 5,
        jwksUri: `https://${process.env.AUTH0_DOMAIN}/.well-known/jwks.json`
    }) as GetVerificationKey,
    audience: process.env.AUTH0_API_AUDIENCE || `https://${process.env.AUTH0_DOMAIN}/api/v2/`,
    issuer: `https://${process.env.AUTH0_DOMAIN}/`,
    algorithms: ['RS256']
}) : (req: any, res: any, next: any) => next();

// Static files for frontend
app.use(express.static(path.join(__dirname, '../public')));

// Public API Routes
app.use('/api/novels', novelRoutes);
app.use('/api/chapters', chapterRoutes);

// Protected Admin API Routes (require JWT)
app.use('/api/admin', checkJwt, adminRoutes);

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'gateway' });
});

// Auth config endpoint for frontend
app.get('/api/auth/config', (req, res) => {
    res.json({
        domain: process.env.AUTH0_DOMAIN || '',
        clientId: process.env.AUTH0_FRONTEND_CLIENT_ID || '',
        audience: process.env.AUTH0_API_AUDIENCE || `https://${process.env.AUTH0_DOMAIN}/api/v2/`,
    });
});

// Serve frontend for all other routes
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Error handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err.name === 'UnauthorizedError') {
        return res.status(401).json({ success: false, error: 'Invalid or missing token' });
    }
    console.error(err.stack);
    res.status(500).json({ success: false, error: 'Internal server error' });
});

async function start() {
    try {
        await initDatabase();
        console.log('Database initialized');

        app.listen(PORT, () => {
            console.log(`Gateway running on port ${PORT}`);
        });
    } catch (error) {
        console.error('Failed to start gateway:', error);
        process.exit(1);
    }
}

start();
