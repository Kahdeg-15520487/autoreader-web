let auth0Client = null;
let accessToken = null;

// Initialize Auth0
async function initAuth0() {
    try {
        const configRes = await fetch('/api/auth/config');
        const config = await configRes.json();

        if (!config.domain || !config.clientId) {
            console.log('Auth0 not configured, showing admin without auth');
            showAdminContent();
            return;
        }

        auth0Client = await auth0.createAuth0Client({
            domain: config.domain,
            clientId: config.clientId,
            authorizationParams: {
                redirect_uri: window.location.origin + '/admin/',
                audience: config.audience,
                connection: 'novel-reader-admin'
            },
            cacheLocation: 'localstorage',
        });

        // Handle redirect callback
        if (window.location.search.includes('code=')) {
            await auth0Client.handleRedirectCallback();
            window.history.replaceState({}, document.title, '/admin/');
        }

        // Check if authenticated
        const isAuthenticated = await auth0Client.isAuthenticated();

        if (isAuthenticated) {
            accessToken = await auth0Client.getTokenSilently();
            const user = await auth0Client.getUser();
            document.getElementById('userEmail').textContent = user.email || user.name;
            document.getElementById('logoutBtn').style.display = 'inline-block';
            showAdminContent();
        } else {
            showLoginPrompt();
        }
    } catch (error) {
        console.error('Auth0 init error:', error);
        showLoginPrompt();
    }
}

function showLoginPrompt() {
    document.getElementById('loginPrompt').style.display = 'block';
    document.getElementById('adminContent').style.display = 'none';
}

function showAdminContent() {
    document.getElementById('loginPrompt').style.display = 'none';
    document.getElementById('adminContent').style.display = 'block';
    loadStats();
}

// Login button
document.getElementById('loginBtn').addEventListener('click', async () => {
    if (auth0Client) {
        await auth0Client.loginWithRedirect();
    }
});

// Logout button
document.getElementById('logoutBtn').addEventListener('click', async () => {
    if (auth0Client) {
        await auth0Client.logout({
            logoutParams: { returnTo: window.location.origin }
        });
    }
});

// Tab navigation
const navBtns = document.querySelectorAll('.nav-btn');
const tabContents = document.querySelectorAll('.tab-content');

navBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;

        navBtns.forEach(b => b.classList.remove('active'));
        tabContents.forEach(t => t.classList.remove('active'));

        btn.classList.add('active');
        document.getElementById(tab).classList.add('active');

        if (tab === 'dashboard') loadStats();
        if (tab === 'providers') loadProviders();
        if (tab === 'jobs') loadJobs();
        if (tab === 'settings') loadSettings();
    });
});

// API helper with JWT auth
async function api(endpoint, options = {}) {
    const headers = {
        'Content-Type': 'application/json',
        ...options.headers,
    };

    // Add Bearer token if available
    if (accessToken) {
        headers['Authorization'] = `Bearer ${accessToken}`;
    }

    const res = await fetch(`/api/admin${endpoint}`, {
        ...options,
        headers,
    });

    if (res.status === 401) {
        showLoginPrompt();
        return { success: false, error: 'Unauthorized' };
    }

    return res.json();
}

// Dashboard
async function loadStats() {
    const result = await api('/jobs/stats');
    if (result.success) {
        document.getElementById('crawlWaiting').textContent = result.data.crawl.waiting;
        document.getElementById('crawlActive').textContent = result.data.crawl.active;
        document.getElementById('translateWaiting').textContent = result.data.translate.waiting;
        document.getElementById('translateActive').textContent = result.data.translate.active;
    }
}

document.getElementById('refreshStats').addEventListener('click', loadStats);

// LLM Providers
async function loadProviders() {
    const result = await api('/llm-providers');
    if (result.success) {
        const list = document.getElementById('providerList');
        list.innerHTML = result.data.map(p => `
      <div class="provider-item" data-id="${p.id}">
        <div class="provider-info">
          <h4>${escapeHtml(p.name)}${p.isActive ? '<span class="active-badge">Active</span>' : ''}</h4>
          <div class="meta">${p.type} - ${p.model} - ${p.apiUrl}</div>
        </div>
        <div class="provider-actions">
          ${!p.isActive ? `<button class="btn btn-sm btn-success" onclick="setActiveProvider('${p.id}')">Set Active</button>` : ''}
          <button class="btn btn-sm btn-danger" onclick="deleteProvider('${p.id}')">Delete</button>
        </div>
      </div>
    `).join('');
    }
}

document.getElementById('addProviderBtn').addEventListener('click', async () => {
    const name = document.getElementById('providerName').value.trim();
    const type = document.getElementById('providerType').value;
    const apiUrl = document.getElementById('providerUrl').value.trim();
    const apiKey = document.getElementById('providerKey').value.trim();
    const model = document.getElementById('providerModel').value.trim();

    if (!name || !apiUrl || !model) {
        alert('Name, URL, and Model are required');
        return;
    }

    const result = await api('/llm-providers', {
        method: 'POST',
        body: JSON.stringify({ name, type, apiUrl, apiKey, model }),
    });

    if (result.success) {
        document.getElementById('providerName').value = '';
        document.getElementById('providerUrl').value = '';
        document.getElementById('providerKey').value = '';
        document.getElementById('providerModel').value = '';
        loadProviders();
    } else {
        alert(result.error || 'Failed to add provider');
    }
});

async function setActiveProvider(id) {
    await api(`/llm-providers/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: true }),
    });
    loadProviders();
}

async function deleteProvider(id) {
    if (!confirm('Delete this provider?')) return;
    await api(`/llm-providers/${id}`, { method: 'DELETE' });
    loadProviders();
}

// Jobs
async function loadJobs() {
    const status = document.getElementById('jobStatus').value;
    const endpoint = status ? `/jobs/chapters?status=${status}` : '/jobs/chapters';

    const result = await api(endpoint);
    if (result.success) {
        const list = document.getElementById('jobList');
        list.innerHTML = result.data.map(job => `
      <div class="job-item">
        <div class="job-info">
          <div class="title">${escapeHtml(job.title)}</div>
          <div class="meta">${escapeHtml(job.novelTitle)} - Chapter ${job.chapterNumber}</div>
        </div>
        <div class="job-actions">
          <span class="status-badge status-${job.status}">${job.status}</span>
          ${['error', 'pending', 'crawled'].includes(job.status) ?
                `<button class="btn btn-sm" onclick="restartJob('${job.id}')">Restart</button>` : ''}
          ${job.status === 'translated' ?
                `<button class="btn btn-sm" onclick="retranslateJob('${job.id}')">Retranslate</button>` : ''}
        </div>
      </div>
    `).join('');
    }
}

document.getElementById('filterJobs').addEventListener('click', loadJobs);

async function restartJob(id) {
    await api(`/jobs/chapters/${id}/restart`, { method: 'POST' });
    loadJobs();
}

async function retranslateJob(id) {
    await api(`/jobs/chapters/${id}/retranslate`, { method: 'POST' });
    loadJobs();
}

// Settings
async function loadSettings() {
    const langResult = await api('/settings/default_target_lang');
    if (langResult.success && langResult.data?.value) {
        document.getElementById('defaultTargetLang').value = langResult.data.value;
    }

    const chunkResult = await api('/settings/translation_chunk_size');
    if (chunkResult.success && chunkResult.data?.value) {
        document.getElementById('translationChunkSize').value = chunkResult.data.value;
    }
}

document.getElementById('saveTargetLang').addEventListener('click', async () => {
    const value = document.getElementById('defaultTargetLang').value;
    await api('/settings/default_target_lang', {
        method: 'PUT',
        body: JSON.stringify({ value }),
    });
    alert('Setting saved!');
});

document.getElementById('saveChunkSize').addEventListener('click', async () => {
    const value = document.getElementById('translationChunkSize').value;
    await api('/settings/translation_chunk_size', {
        method: 'PUT',
        body: JSON.stringify({ value }),
    });
    alert('Chunk size saved!');
});

// Utils
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text || '';
    return div.innerHTML;
}

// Init
initAuth0();
