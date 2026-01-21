// State
let novels = [];
let currentNovel = null;
let chapters = [];
let currentChapter = null;
let currentChapterIndex = -1;

// Elements
const novelUrl = document.getElementById('novelUrl');
const sourceLanguage = document.getElementById('sourceLanguage');
const targetLanguage = document.getElementById('targetLanguage');
const addNovelBtn = document.getElementById('addNovelBtn');
const novelsContainer = document.getElementById('novels');
const chaptersContainer = document.getElementById('chapters');
const novelList = document.getElementById('novelList');
const chapterList = document.getElementById('chapterList');
const backToNovels = document.getElementById('backToNovels');
const currentNovelTitle = document.getElementById('currentNovelTitle');
const readerContent = document.getElementById('readerContent');
const chapterTitle = document.getElementById('chapterTitle');
const prevChapter = document.getElementById('prevChapter');
const nextChapter = document.getElementById('nextChapter');
const retranslateBtn = document.getElementById('retranslateBtn');
const statusText = document.getElementById('statusText');
const toggleSidebar = document.getElementById('toggleSidebar');
const sidebar = document.getElementById('sidebar');
const closeSidebar = document.getElementById('closeSidebar');

// API calls
async function api(endpoint, options = {}) {
    const res = await fetch(`/api${endpoint}`, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...options.headers,
        },
    });
    return res.json();
}

// Load novels
async function loadNovels() {
    const result = await api('/novels');
    if (result.success) {
        novels = result.data;
        renderNovels();
    }
}

function renderNovels() {
    novelsContainer.innerHTML = novels.map(novel => `
    <div class="novel-item" data-id="${novel.id}">
      <div class="title">${escapeHtml(novel.title)}</div>
      <div class="meta">${novel.sourceLanguage} → ${novel.targetLanguage}</div>
    </div>
  `).join('');

    novelsContainer.querySelectorAll('.novel-item').forEach(el => {
        el.addEventListener('click', () => selectNovel(el.dataset.id));
    });
}

// Add novel
addNovelBtn.addEventListener('click', async () => {
    const url = novelUrl.value.trim();
    if (!url) return;

    addNovelBtn.disabled = true;
    addNovelBtn.innerHTML = '<span class="loading"></span>';

    try {
        const result = await api('/novels', {
            method: 'POST',
            body: JSON.stringify({
                url,
                sourceLanguage: sourceLanguage.value,
                targetLanguage: targetLanguage.value,
            }),
        });

        if (result.success) {
            novelUrl.value = '';
            await loadNovels();
            selectNovel(result.data.id);
        } else {
            alert(result.error || 'Failed to add novel');
        }
    } finally {
        addNovelBtn.disabled = false;
        addNovelBtn.textContent = 'Add Novel';
    }
});

// Select novel
async function selectNovel(novelId) {
    currentNovel = novels.find(n => n.id === novelId);
    if (!currentNovel) return;

    currentNovelTitle.textContent = currentNovel.title;
    novelList.classList.add('hidden');
    chapterList.classList.remove('hidden');

    await loadChapters(novelId);
}

async function loadChapters(novelId) {
    chaptersContainer.innerHTML = '<div class="loading"></div>';

    const result = await api(`/chapters/novel/${novelId}`);
    if (result.success) {
        chapters = result.data;
        renderChapters();
    }
}

function renderChapters() {
    if (chapters.length === 0) {
        chaptersContainer.innerHTML = '<div class="meta">Crawling chapters... Refresh in a moment.</div>';
        setTimeout(() => loadChapters(currentNovel.id), 5000);
        return;
    }

    chaptersContainer.innerHTML = chapters.map((ch, i) => `
    <div class="chapter-item" data-id="${ch.id}" data-index="${i}">
      <div class="title">${escapeHtml(ch.title)}</div>
      <span class="status status-${ch.status}">${ch.status}</span>
    </div>
  `).join('');

    chaptersContainer.querySelectorAll('.chapter-item').forEach(el => {
        el.addEventListener('click', () => selectChapter(el.dataset.id, parseInt(el.dataset.index)));
    });
}

// Back to novels
backToNovels.addEventListener('click', () => {
    novelList.classList.remove('hidden');
    chapterList.classList.add('hidden');
    currentNovel = null;
    chapters = [];
});

// Select chapter
async function selectChapter(chapterId, index) {
    currentChapterIndex = index;

    readerContent.innerHTML = '<div class="loading"></div>';
    chapterTitle.textContent = 'Loading...';

    const result = await api(`/chapters/${chapterId}`);
    if (result.success) {
        currentChapter = result.data;
        renderChapter();
        updateNavButtons();
    }
}

function renderChapter() {
    chapterTitle.textContent = currentChapter.title;

    const content = currentChapter.translatedContent || currentChapter.originalContent;

    if (content) {
        readerContent.innerHTML = `<div class="chapter-content">${escapeHtml(content)}</div>`;
        retranslateBtn.classList.remove('hidden');
    } else {
        readerContent.innerHTML = `
      <div class="welcome">
        <h2>Chapter is being processed...</h2>
        <p>Status: ${currentChapter.status}</p>
      </div>
    `;
        retranslateBtn.classList.add('hidden');

        // Auto-refresh if still processing
        if (['crawling', 'translating'].includes(currentChapter.status)) {
            setTimeout(() => selectChapter(currentChapter.id, currentChapterIndex), 3000);
        }
    }

    statusText.textContent = `Status: ${currentChapter.status}`;
}

function updateNavButtons() {
    prevChapter.disabled = currentChapterIndex <= 0;
    nextChapter.disabled = currentChapterIndex >= chapters.length - 1;
}

// Navigation
prevChapter.addEventListener('click', () => {
    if (currentChapterIndex > 0) {
        const prevCh = chapters[currentChapterIndex - 1];
        selectChapter(prevCh.id, currentChapterIndex - 1);
    }
});

nextChapter.addEventListener('click', () => {
    if (currentChapterIndex < chapters.length - 1) {
        const nextCh = chapters[currentChapterIndex + 1];
        selectChapter(nextCh.id, currentChapterIndex + 1);
    }
});

// Retranslate
retranslateBtn.addEventListener('click', async () => {
    if (!currentChapter) return;

    retranslateBtn.disabled = true;

    const result = await api(`/chapters/${currentChapter.id}/retranslate`, { method: 'POST' });
    if (result.success) {
        statusText.textContent = 'Retranslation queued...';
        setTimeout(() => selectChapter(currentChapter.id, currentChapterIndex), 2000);
    }

    retranslateBtn.disabled = false;
});

// Toggle sidebar
toggleSidebar.addEventListener('click', () => {
    sidebar.classList.toggle('collapsed');
    localStorage.setItem('sidebarCollapsed', sidebar.classList.contains('collapsed'));
});

// Close sidebar button (mobile)
closeSidebar.addEventListener('click', () => {
    sidebar.classList.add('collapsed');
    localStorage.setItem('sidebarCollapsed', 'true');
});

// Restore sidebar state from localStorage (desktop only)
// On mobile, we want it hidden by default
const isMobile = window.innerWidth <= 768;
if (!isMobile && localStorage.getItem('sidebarCollapsed') === 'true') {
    sidebar.classList.add('collapsed');
} else if (isMobile) {
    // Start collapsed on mobile
    sidebar.classList.add('collapsed');
}

// Utils
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Init
loadNovels();
