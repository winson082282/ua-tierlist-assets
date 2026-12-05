// Google Sheet CSV 網址
//const SHEET_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTjV26EfSqCY1ztrkCsPVfj3DkKW9Yz_rlYNsjumSrm72yyZGL6eTc-ETFFymI1s-nthf_FVi2OhP2v/pub?gid=218268368&single=true&output=csv';
const SHEET_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTjV26EfSqCY1ztrkCsPVfj3DkKW9Yz_rlYNsjumSrm72yyZGL6eTc-ETFFymI1s-nthf_FVi2OhP2v/pub?gid=142384709&single=true&output=csv';

// 選項分頁
const FILTER_OPTIONS_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTjV26EfSqCY1ztrkCsPVfj3DkKW9Yz_rlYNsjumSrm72yyZGL6eTc-ETFFymI1s-nthf_FVi2OhP2v/pub?gid=2069717497&single=true&output=csv';

// 顏色映射
const colorMap = {
    '紅': 'ua-red',
    '紫': 'ua-purple',
    '藍': 'ua-blue',
    '綠': 'ua-green',
    '黃': 'ua-yellow'
};

// 顏色排序順序（分數段內排序用）
const colorOrder = {
    '黃': 0,
    '藍': 1,
    '紫': 2,
    '綠': 3,
    '紅': 4
};

let allCards = []; // 儲存所有牌組資料
let imageObserver = null;
let currentSortMode = 'color'; // 'color'：顏色優先；'first'：初彈；'latest'：最新彈；'latestPR'：最新彈(含點卡)
let prioritizeDiffBadge = true; // 是否將有 diff-badge 的卡片排在同分數段最前面

function loadDeckImage(img) {
    if (!img || img.dataset.loaded === 'true') return;

    const realSrc = img.dataset.src;
    if (!realSrc) return;

    img.dataset.loaded = 'true';
    img.src = realSrc;
}

function initLazyLoadImages(root) {
    const scope = root || document;
    const images = Array.from(scope.querySelectorAll('img[data-src]'));
    if (images.length === 0) return;

    if ('IntersectionObserver' in window) {
        if (!imageObserver) {
            imageObserver = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    if (!entry.isIntersecting) return;
                    loadDeckImage(entry.target);
                    imageObserver.unobserve(entry.target);
                });
            }, {
                root: null,
                rootMargin: '300px 0px',
                threshold: 0.01
            });
        }

        images.forEach(function (img) {
            if (img.dataset.loaded === 'true') return;
            imageObserver.observe(img);
        });
        return;
    }

    images.forEach(loadDeckImage);
}

function waitForImageLoad(img) {
    return new Promise(function (resolve) {
        if (!img) {
            resolve();
            return;
        }

        const realSrc = img.dataset.src;
        if (!realSrc) {
            resolve();
            return;
        }

        // complete=true 代表成功或失敗都已結束，不需再等待事件。
        if (img.complete) {
            resolve();
            return;
        }

        const timeout = setTimeout(onDone, 5000);
        function onDone() {
            clearTimeout(timeout);
            img.removeEventListener('load', onDone);
            img.removeEventListener('error', onDone);
            resolve();
        }

        img.addEventListener('load', onDone);
        img.addEventListener('error', onDone);
        loadDeckImage(img);
    });
}

async function forceLoadTierImages(root, onProgress) {
    if (!root) return;

    const images = Array.from(root.querySelectorAll('img[data-src]'));
    const total = images.length;
    let doneCount = 0;

    if (typeof onProgress === 'function') onProgress(doneCount, total);

    // 先強制把所有 lazy 圖片切換到真實來源，再統一等待完成。
    images.forEach(function (img) {
        if (!img) return;
        const realSrc = img.dataset.src;
        if (!realSrc) return;

        if (img.dataset.loaded !== 'true' || img.getAttribute('src') !== realSrc) {
            img.dataset.loaded = 'true';
            img.src = realSrc;
        }
    });

    await Promise.all(images.map(function (img) {
        return waitForImageLoad(img).then(function () {
            doneCount += 1;
            if (typeof onProgress === 'function') onProgress(doneCount, total);
        });
    }));
}

function buildCardImg(card, isLazyCard) {
    const defaultImg = 'https://placehold.co/100x100';
    const lazyPlaceholderImg = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    const imageSrc = card.src || defaultImg;
    const commonAttrs = `
        data-color="${card.color}"
        data-series="${card.series}"
        crossorigin="anonymous"
        onerror="this.onerror=null; this.src='${defaultImg}';"
      `;

    if (isLazyCard) {
        return `<img${commonAttrs} src="${lazyPlaceholderImg}" data-src="${imageSrc}" loading="lazy" />`;
    }

    return `<img${commonAttrs} src="${imageSrc}" />`;
}

// 依目前選取的系列，計算實際存在的顏色集合；未選系列則回傳 null 代表全部可用
function getAvailableColors(selectedSeries) {
    if (!selectedSeries || selectedSeries.length === 0) return null;
    const matched = allCards.filter(c => selectedSeries.includes(c.series));
    return new Set(matched.map(c => c.color));
}

// 依可用顏色集合，停用/恢復顏色 checkbox；已勾選但變不可用時自動取消勾選
function updateColorAvailability(selectedSeries) {
    const availableColors = getAvailableColors(selectedSeries);
    document.querySelectorAll('#color-checkboxes input[type="checkbox"]').forEach(cb => {
        const isAvailable = !availableColors || availableColors.has(cb.value);
        if (!isAvailable) {
            cb.checked = false;
            cb.disabled = true;
        } else {
            cb.disabled = false;
        }
    });
}

function updateScoreAvailability(selectedSeries) {
    const availableScores = new Set(allCards
        .filter(c => selectedSeries.length === 0 || selectedSeries.includes(c.series))
        .map(c => String(c.score)));
    document.querySelectorAll('#score-checkboxes input[type="checkbox"]').forEach(cb => {
        const isAvailable = availableScores.has(cb.value);
        if (!isAvailable) cb.checked = false;
        cb.disabled = !isAvailable;
    });
}

let seriesFilterEl = null;
let bootstrapDone = false;
let syncFilterSpacerHeight = null;
const FILTER_TOP_OFFSET = 20;
let tierListContainerEl = null;
let hostContainerEl = null;
let isBloggerHostMode = false;

function detectHostContainer(tierListContainer) {
    if (!tierListContainer) return null;

    const hostByClosest = tierListContainer.closest('.post-body.entry-content');
    if (hostByClosest) return hostByClosest;

    const parent = tierListContainer.parentElement;
    if (!parent) return null;

    const hasAllClasses = parent.classList.contains('post-body') 
        && parent.classList.contains('entry-content');
        //&& parent.classList.contains('float-container');

    return hasAllClasses ? parent : null;
}

function setupFilterFloatingLayout() {
    const filterSection = document.getElementById('filter-section');
    const spacer = document.getElementById('filter-section-spacer');
    if (!filterSection || !spacer || !tierListContainerEl) return null;

    filterSection.style.setProperty('--filter-top-offset', FILTER_TOP_OFFSET + 'px');

    let rafId = 0;

    function updateFilterFloatingPosition() {
        if (!isBloggerHostMode) return;

        const containerRect = tierListContainerEl.getBoundingClientRect();
        const containerTopInPage = window.scrollY + containerRect.top;
        const filterHeight = filterSection.getBoundingClientRect().height;
        const minTop = FILTER_TOP_OFFSET;
        const maxTop = Math.max(minTop, tierListContainerEl.scrollHeight - filterHeight);
        const scrolledTop = window.scrollY - containerTopInPage + FILTER_TOP_OFFSET;
        const nextTop = Math.min(maxTop, Math.max(minTop, scrolledTop));

        filterSection.style.top = Math.round(nextTop) + 'px';
    }

    function updateSpacerHeight() {
        rafId = 0;
        const topOffset = isBloggerHostMode
            ? FILTER_TOP_OFFSET
            : (parseFloat(window.getComputedStyle(filterSection).top) || 0);
        const filterHeight = filterSection.getBoundingClientRect().height;
        const spacerHeight = Math.max(0, Math.ceil(filterHeight + topOffset));
        spacer.style.height = spacerHeight + 'px';
        updateFilterFloatingPosition();
    }

    function scheduleUpdate() {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(updateSpacerHeight);
    }

    scheduleUpdate();
    window.addEventListener('resize', scheduleUpdate);

    if (isBloggerHostMode) {
        window.addEventListener('scroll', scheduleUpdate, { passive: true });
        if (hostContainerEl) {
            hostContainerEl.addEventListener('scroll', scheduleUpdate, { passive: true });
        }
    }

    if ('ResizeObserver' in window) {
        const resizeObserver = new ResizeObserver(scheduleUpdate);
        resizeObserver.observe(filterSection);
    }

    return scheduleUpdate;
}

function setupFilterSectionToggle() {
    const filterSection = document.getElementById('filter-section');
    const toggleBtn = document.getElementById('toggle-filter-section');
    const toggleState = toggleBtn ? toggleBtn.querySelector('.toggle-state') : null;
    if (!filterSection || !toggleBtn) return;

    function applyFilterCollapseState(collapsed) {
        filterSection.classList.toggle('is-collapsed', collapsed);
        filterSection.classList.toggle('is-expanded', !collapsed);
        toggleBtn.setAttribute('aria-expanded', String(!collapsed));
        if (toggleState) toggleState.textContent = collapsed ? '展開' : '收合';
        updateFilterHeader();
    }

    applyFilterCollapseState(true);

    toggleBtn.addEventListener('click', function () {
        const collapsed = !filterSection.classList.contains('is-collapsed');
        applyFilterCollapseState(collapsed);
        if (syncFilterSpacerHeight) syncFilterSpacerHeight();
    });
}

// Blogger 可能將內嵌腳本中的文字轉為 HTML 實體；顯示時統一還原。
function decodeDisplayText(text) {
    return String(text == null ? '' : text)
        .replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z][\da-z]+));/gi, function (entity, decimal, hexadecimal, named) {
            if (decimal || hexadecimal) {
                const codePoint = decimal ? Number(decimal) : parseInt(hexadecimal, 16);
                return codePoint <= 0x10FFFF ? String.fromCodePoint(codePoint) : entity;
            }

            const decoder = document.createElement('textarea');
            decoder.innerHTML = entity;
            return decoder.value;
        });
}

function setLoadingText(text, isFinished = false) {
    const decodedText = decodeDisplayText(text);
    const displayValue = decodedText.trim() ? '' : 'none';
    const loadingEl = document.getElementById('card-loading');
    const loadingRowEl = document.querySelector('.loading-row');
    const loaderEl = document.querySelector('.loader');

    loadingRowEl.style.display = displayValue;
    loaderEl.style.display = isFinished ? 'none' : '';
    loadingEl.textContent = decodedText;
}

function updateDownloadProgress(progressKey, receivedBytes, totalBytes, isFinished) {
    const progressEl = document.getElementById(progressKey + '-progress');
    const textEl = document.getElementById(progressKey + '-progress-text');
    if (!progressEl || !textEl) return;

    if (isFinished) {
        progressEl.value = 100;
        textEl.textContent = '下載完成';
        return;
    }

    if (totalBytes > 0) {
        progressEl.value = Math.min(100, receivedBytes / totalBytes * 100);
        textEl.textContent = Math.round(receivedBytes / totalBytes * 100) + '%';
    } else {
        progressEl.removeAttribute('value');
        textEl.textContent = Math.round(receivedBytes / 1024) + ' KB';
    }
}

async function fetchTextWithProgress(url, progressKey) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('HTTP ' + response.status);

    if (!response.body || !response.body.getReader) {
        const text = await response.text();
        updateDownloadProgress(progressKey, text.length, 0, true);
        return text;
    }

    const reader = response.body.getReader();
    const totalBytes = Number(response.headers.get('content-length')) || 0;
    const chunks = [];
    let receivedBytes = 0;
    updateDownloadProgress(progressKey, 0, totalBytes, false);

    while (true) {
        const result = await reader.read();
        if (result.done) break;
        chunks.push(result.value);
        receivedBytes += result.value.length;
        updateDownloadProgress(progressKey, receivedBytes, totalBytes, false);
    }

    const bytes = new Uint8Array(receivedBytes);
    let offset = 0;
    chunks.forEach(function (chunk) {
        bytes.set(chunk, offset);
        offset += chunk.length;
    });

    updateDownloadProgress(progressKey, receivedBytes, totalBytes, true);
    return new TextDecoder().decode(bytes);
}

function getSeriesFilterValues() {
    if (!seriesFilterEl) return [];
    const currentValue = seriesFilterEl.value;
    if (Array.isArray(currentValue)) return currentValue;
    if (!currentValue) return [];
    return [currentValue];
}

function updateFilterHeader() {
    const title = document.getElementById('filter-condition-count');
    const filterSection = document.getElementById('filter-section');
    if (!title || !filterSection) return;

    const count = getSeriesFilterValues().length +
        document.querySelectorAll('#color-checkboxes input[type="checkbox"]:checked, #score-checkboxes input[type="checkbox"]:checked').length;
    let text = '篩選條件(' + count + ')';
    if (filterSection.classList.contains('is-collapsed')) {
        const selectedSort = document.querySelector('#sort-radio-group input[name="sort-mode"]:checked');
        const sortLabel = selectedSort && selectedSort.closest('label').querySelector('span');
        const diffPriority = document.getElementById('diff-priority-checkbox');
        if (sortLabel) text += ' ｜ 依' + sortLabel.textContent.trim();
        if (sortLabel && diffPriority && diffPriority.checked) text += '（異動優先）';
    }
    title.textContent = decodeDisplayText(text);
}

function initSeriesFilter(filterOptions) {
    VirtualSelect.init({
        ele: '#series-filter',
        options: filterOptions || [],
        multiple: true,
        placeholder: '請選擇系列...',
        search: false,
        disableSelectAll: true,
        showValueAsTags: true,
        hasOptionDescription: true,
        popupDropboxBreakpoint: '3000px',

        // 自訂選中後 Tag 顯示的內容，若有別名就顯示別名，沒有就退回顯示 label
        selectedLabelRenderer: function (option) { return option.alias || option.label; }
    });

    // Virtual Select 會把原生 select 換成同 id 的容器，初始化後重新抓一次。
    seriesFilterEl = document.getElementById('series-filter');
}

function bootstrapTierList() {
    if (bootstrapDone) return;
    bootstrapDone = true;

    tierListContainerEl = document.querySelector('.tier-list-container');
    hostContainerEl = detectHostContainer(tierListContainerEl);
    isBloggerHostMode = !!hostContainerEl;

    // 供 style.css 僅在 Blogger 套用外層寬度與置中修正，不影響獨立頁面。
    document.body.classList.toggle('tier-list-blogger-host', isBloggerHostMode);
    if (tierListContainerEl) {
        tierListContainerEl.classList.toggle('in-blogger-host', isBloggerHostMode);
    }

    setupFilterSectionToggle();
    syncFilterSpacerHeight = setupFilterFloatingLayout();

    seriesFilterEl = document.getElementById('series-filter');

    let cardsLoaded = false;

    function triggerFilter() {
        const selectedSeries = getSeriesFilterValues();
        if (cardsLoaded) {
            updateColorAvailability(selectedSeries);
            updateScoreAvailability(selectedSeries);
        }
        const selectedColors = Array.from(document.querySelectorAll('#color-checkboxes input[type="checkbox"]:checked')).map(i => i.value);
        const selectedScores = Array.from(document.querySelectorAll('#score-checkboxes input[type="checkbox"]:checked')).map(i => i.value);
        updateFilterHeader();
        filterCards(selectedSeries, selectedColors, selectedScores);
    }

    const sortRadioGroup = document.getElementById('sort-radio-group');
    if (sortRadioGroup) {
        sortRadioGroup.addEventListener('change', function (e) {
            if (e.target.id === 'diff-priority-checkbox') {
                prioritizeDiffBadge = e.target.checked;
            } else if (e.target.name === 'sort-mode') {
                currentSortMode = e.target.value;
            } else {
                return;
            }
            if (cardsLoaded) renderCards(allCards);
            triggerFilter();
        });
    }

    ['color', 'score'].forEach(function (type) {
        const container = document.getElementById(type + '-checkboxes');
        const clearButton = document.getElementById('clear-' + type + '-filter');
        if (container) container.addEventListener('change', triggerFilter);
        if (clearButton && container) {
            clearButton.addEventListener('click', function () {
                container.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
                triggerFilter();
            });
        }
    });

    // 「匯出圖片」按鈕：將目前畫面的分數表（含篩選結果）匯出成 JPG 圖片
    const exportImageBtn = document.getElementById('export-image-btn');
    if (exportImageBtn) {
        exportImageBtn.addEventListener('click', exportTierListImage);
    }

    // 同時載入選項與卡片資料
    setLoadingText('正在連線取得資料...');
    Promise.all([
        loadSeriesFilterOptions().then(function (opts) {
            setLoadingText('系列選項載入完成，等待卡片資料...');
            return opts;
        }),
        loadCardsFromSheet().then(function (cards) {
            setLoadingText('卡片資料載入完成（共 ' + cards.length + ' 張），正在繪製分數表...');
            return cards;
        })
    ])
    .then(function ([seriesData, cards]) {
            allCards = cards;
            cardsLoaded = true;
            setLoadingText('正在繪製分數表...');
            renderCards(allCards);
            setLoadingText('正在初始化篩選器...');
            initSeriesFilter(seriesData.options);
            window.dispatchEvent(new CustomEvent('tierlist:ready', {
                detail: { cards: allCards, seriesIndexes: seriesData.indexes }
            }));
            if (syncFilterSpacerHeight) syncFilterSpacerHeight();

            if (seriesFilterEl) seriesFilterEl.addEventListener('change', triggerFilter);

            // 讓初始畫面和目前篩選狀態一致。
            setLoadingText('正在排列...');
            triggerFilter();
            setLoadingText('', true);
    })
    .catch(function (err) {
        setLoadingText('資料載入失敗，請重新整理頁面。', true);
        window.dispatchEvent(new CustomEvent('tierlist:error', {
            detail: { error: err }
        }));
        console.error('[ERROR] 完整錯誤訊息：', err.message);
        console.error('[ERROR] 完整堆疊：', err.stack);
        console.error('Google Sheet 讀取錯誤：', err);
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapTierList);
} else {
    // main.js 可能在 DOMContentLoaded 之後才載入，這時要直接啟動。
    bootstrapTierList();
}

// 從選項分頁動態載入選項陣列
async function loadSeriesFilterOptions() {
    const csvText = await fetchTextWithProgress(FILTER_OPTIONS_URL, 'filter-options');
    setLoadingText('系列資料成功載入，正在解析...');
    const lines = csvText.trim().split('\n');
    const groupMap = {}; // { groupName: [...options] }
    const ungroupedOptions = [];
    const indexes = [];

    for (let i = 1; i < lines.length; i++) {
        const fields = parseCSVLine(lines[i].trim());
        //跳過表頭
        if (!fields || fields.length < 2) continue;

        const value = fields[0].trim();
        const label = fields[1].trim();

        if (!value || !label) continue;

        const alias = fields[2] ? fields[2].trim() : '';
        const index = fields[3] ? fields[3].trim() : '';
        const group = fields[4] ? fields[4].trim() : '';
        const count = fields[5] ? fields[5].trim() : '—';
        const average = fields[6] ? fields[6].trim() : '—';
        const highest = fields[7] ? fields[7].trim() : '—';
        const lowest = fields[8] ? fields[8].trim() : '—';
        const description_old = `${alias} 數量: ${count}個 · 平均分數: ${average} · 最高分數: ${highest} · 最低分數: ${lowest}`;
        const description = `數量: ${count}個 · 最高: ${highest}分 · 最低: ${lowest}分`;
        const option = { value: value, label: label, description: description, alias: alias };
        indexes.push({ id: value, index: index });

        if (group) {
            if (!groupMap[group]) groupMap[group] = [];
            groupMap[group].push(option);
        } else {
            ungroupedOptions.push(option);
        }
    }

    // 組合成 Virtual Select 格式
    const result = [];

    // 先加 grouped options（倒序）
    Object.entries(groupMap).reverse().forEach(([groupName, options]) => {
        result.push({ label: `發售年度: ${groupName}`, options: [...options].reverse() });
    });

    // 再加 ungrouped options
    result.push(...ungroupedOptions);

    return { options: result, indexes: indexes };
}

// --- 從 Google Sheet 讀取卡片資料 ---
async function loadCardsFromSheet() {
    const csvText = await fetchTextWithProgress(SHEET_CSV_URL, 'sheet-csv');
    setLoadingText('卡片資料成功載入，正在解析...');
    const lines = csvText.trim().split('\n');
    const cards = [];

    for (let i = 1; i < lines.length; i++) {
        const fields = parseCSVLine(lines[i].trim());
        if (!fields || fields.length < 3) continue;

        // const imgurl = 'https://res.cloudinary.com/mizuoni/image/upload/';
        //const imgurl = 'https://cdn.jsdelivr.net/gh/winson082282/ua-tierlist-assets@main/DeckIcon/';
        const imgurl = 'https://i.postimg.cc/';
        const score = parseInt(fields[1]);
        const diff = fields[2] ? fields[2].trim() : '';
        const series = fields[3] ? fields[3].trim() : '';
        const color = fields[4] ? fields[4].trim() : '';
        const iconName = fields[5] ? fields[5].trim() : '';
        const PostimgID = fields[6] ? fields[6].trim() : null;
        const firstReleaseDate = fields[7] ? fields[7].trim() : '';
        const latestReleaseDate = fields[8] ? fields[8].trim() : '';
        const latestReleaseDateWithPR = fields[9] ? fields[9].trim() : '';
        const href = fields[10] ? fields[10].trim() : null;
        const src = iconName ? imgurl + PostimgID + '/' + iconName + '.jpg' : '';

        if (!isNaN(score) && src) {
            cards.push({
                id: iconName,
                score,
                color,
                series,
                diff,
                src,
                href: href || null,
                firstReleaseDate,
                latestReleaseDate,
                latestReleaseDateWithPR
            });
        }
    }
    return cards;
}

// --- 解析出售日期字串為 Date 物件（空白回傳 null） ---
function parseReleaseDate(str) {
    if (!str) return null;
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
}

// --- 分數段內排序：1. 顏色（黃→藍→紫→綠→紅） 2. 出售日期倒序（新到舊，空白排最前） ---
function compareCardsForSort(a, b) {
    const colorDiff = (colorOrder[a.color] ?? 999) - (colorOrder[b.color] ?? 999);
    if (colorDiff !== 0) return colorDiff;

    const aDate = parseReleaseDate(a.firstReleaseDate);
    const bDate = parseReleaseDate(b.firstReleaseDate);
    if (!aDate && !bDate) return 0;
    if (!aDate) return -1;
    if (!bDate) return 1;
    return bDate - aDate;
}

// --- 分數段內排序（依指定日期欄位）：1. 日期倒序（新到舊，空白排最前） 2. 顏色（黃→藍→紫→綠→紅） ---
function makeDateFirstComparator(field) {
    return function (a, b) {
        const aDate = parseReleaseDate(a[field]);
        const bDate = parseReleaseDate(b[field]);
        let dateDiff;
        if (!aDate && !bDate) dateDiff = 0;
        else if (!aDate) dateDiff = -1;
        else if (!bDate) dateDiff = 1;
        else dateDiff = bDate - aDate;
        if (dateDiff !== 0) return dateDiff;

        return (colorOrder[a.color] ?? 999) - (colorOrder[b.color] ?? 999);
    };
}

const comparatorBySortMode = {
    color: compareCardsForSort,
    first: makeDateFirstComparator('firstReleaseDate'),
    latest: makeDateFirstComparator('latestReleaseDate'),
    latestPR: makeDateFirstComparator('latestReleaseDateWithPR')
};

// --- comparator 包裝：啟用時把有 diff 的卡片排在同分數段最前面 ---
function withDiffPriority(baseComparator, enabled) {
    if (!enabled) return baseComparator;
    return function (a, b) {
        const aHas = String(a.diff || '').trim() !== '' ? 0 : 1;
        const bHas = String(b.diff || '').trim() !== '' ? 0 : 1;
        if (aHas !== bHas) return aHas - bHas;
        return baseComparator(a, b);
    };
}

// --- CSV 單行欄位解析（正確處理引號） ---
function parseCSVLine(line) {
    const fields = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') {
                current += '"'; i++; // 跳脫的 ""
            } else {
                inQuotes = !inQuotes;
            }
        } else if (ch === ',' && !inQuotes) {
            fields.push(current); current = '';
        } else {
            current += ch;
        }
    }
    fields.push(current);
    return fields;
}

// --- 動態產生分數表 HTML ---
function renderCards(cards) {
    const scores = [...new Set(cards.map(c => c.score))].sort((a, b) => b - a);
    const container = document.getElementById('tier-rows-container');
    let html = '';

    scores.forEach((score, scoreIndex) => {
        html += `<div class="tier-row rank-${score}" data-score="${score}">`;
        html += `  <div class="tier-label"><span>${score}分</span>`;
        html += `    <div class="tier-row-actions" data-html2canvas-ignore="true">`;
        html += `      <button type="button" class="tier-select-all" data-score="${score}">全選</button>`;
        html += `      <button type="button" class="tier-clear-selection" data-score="${score}">取消</button>`;
        html += `    </div>`;
        html += `  </div>`;
        html += `  <div class="tier-content">`;

        const baseComparator = comparatorBySortMode[currentSortMode] || compareCardsForSort;
        const comparator = withDiffPriority(baseComparator, prioritizeDiffBadge);
        cards.filter(c => c.score === score).sort(comparator).forEach(card => {
            const colorClass = colorMap[card.color] || '';
            const isLazyCard = scoreIndex >= 3;
            const img = buildCardImg(card, isLazyCard);

            const inner = card.href
                ? `<a href="${card.href}" target="_blank" rel="noopener noreferrer">${img}</a>`
                : img;
            const linkBadge = card.href ? `<span class="link-badge" data-html2canvas-ignore="true">🔗</span>` : '';
            const diff = String(card.diff || '').trim().toLowerCase();
            let diffBadge = '';

            if (/^\+(?:[1-9]|10)$/.test(diff)) {
                diffBadge = `<span class="diff-badge diff-up" aria-label="排名上升 ${diff.slice(1)}">${diff}</span>`;
            } else if (/^-(?:[1-9]|10)$/.test(diff)) {
                diffBadge = `<span class="diff-badge diff-down" aria-label="排名下降 ${diff.slice(1)}">${diff}</span>`;
            } else if (diff === '0') {
                diffBadge = '<span class="diff-badge diff-same" aria-label="排名沒有變化">±0</span>';
            } else if (diff === 'new') {
                diffBadge = '<span class="diff-badge diff-new" aria-label="新加入">NEW</span>';
            }

            html += `  <div class="deck-card-wrapper" data-deck-id="${escapeHtmlAttribute(card.id)}">`;
            html += `  <div class="deck-card ${colorClass} is-active">`;
            html += `    ${inner}`;
            html += `    ${diffBadge}`;
            html += `    ${linkBadge}`;
            html += `  </div>`;

            html += `</div>`;
        });

        html += `  </div>`;
        html += `</div>`;
    });

    container.innerHTML = html;
    initLazyLoadImages(container);
    window.dispatchEvent(new CustomEvent('tierlist:rendered', {
        detail: { container: container }
    }));
}

function escapeHtmlAttribute(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

// --- 篩選邏輯（系列、顏色和分數） ---
function filterCards(selectedSeries, selectedColors, selectedScores) {
    const hasSeries = selectedSeries && selectedSeries.length > 0;
    const hasColor = selectedColors && selectedColors.length > 0;
    const hasScore = selectedScores && selectedScores.length > 0;

    // 遍歷所有卡片 wrapper，先重置 display
    document.querySelectorAll('.deck-card-wrapper').forEach(wrapper => {
        const cardEl = wrapper.querySelector('.deck-card');
        const img = cardEl.querySelector('img');
        if (!img) return;

        const color = img.dataset.color || '';
        const series = img.dataset.series || '';
        const score = wrapper.closest('.tier-row').dataset.score;

        const seriesMatch = !hasSeries || selectedSeries.includes(series);
        const colorMatch = !hasColor || selectedColors.includes(color);
        const scoreMatch = !hasScore || selectedScores.includes(score);
        wrapper.style.display = seriesMatch && colorMatch && scoreMatch ? '' : 'none';
    });

    // 隱藏空的級距行
    document.querySelectorAll('.tier-row').forEach(row => {
        const visibleWrappers = row.querySelectorAll('.deck-card-wrapper:not([style*="display: none"])').length;
        row.style.display = visibleWrappers > 0 ? '' : 'none';
    });
}

// --- 匯出完整分數表為 JPG 圖片 ---
async function exportTierListImage() {
    const target = document.querySelector('.tier-list-surface');
    const btn = document.getElementById('export-image-btn');
    if (!target || !btn) return;

    const exportWidth = 1400;
    const originalText = btn.textContent;
    const lazyImages = Array.from(target.querySelectorAll('img[loading="lazy"]'));
    btn.disabled = true;
    btn.textContent = '匯出中...';

    let exportNode = null;
    try {
        // 匯出時解除原生 lazy loading，避免未滾動到的圖片不開始載入。
        lazyImages.forEach(function (img) {
            img.removeAttribute('loading');
        });

        await forceLoadTierImages(target, function (done, total) {
            if (total > 0) {
                btn.textContent = '圖片載入中... ' + done + '/' + total;
            } else {
                btn.textContent = '匯出中...';
            }
        });
        btn.textContent = '匯出中...';

        if (!window.TierListImageExport || typeof window.TierListImageExport.exportElementToJpg !== 'function') {
            throw new Error('圖片匯出元件尚未載入。');
        }

        // 複製一份離屏節點加上標題列，避免直接修改畫面上的即時內容。
        exportNode = target.cloneNode(true);
        exportNode.querySelectorAll('[id]').forEach(function (element) {
            element.removeAttribute('id');
        });
        exportNode.style.position = 'fixed';
        exportNode.style.left = '-10000px';
        exportNode.style.top = '0';
        exportNode.style.width = exportWidth + 'px';
        exportNode.style.boxSizing = 'border-box';
        exportNode.style.backgroundColor = '#000';
        exportNode.querySelectorAll('.tier-row, .deck-card-wrapper').forEach(function (element) {
            element.style.display = '';
        });

        const qrText = window.location.href.split('?')[0];
        const header = window.TierListImageExport.buildExportHeader({
            qrText: qrText
        });
        
        const posterUrl = 'https://i.postimg.cc/YS61fSmm/MIZUONI-poster-removeback.png';
        header.classList.add('tier-export-header');
        window.TierListImageExport.setOptionalBackgroundImage(header, posterUrl, false);
        exportNode.insertBefore(header, exportNode.firstChild);

        document.body.appendChild(exportNode);
        await window.TierListImageExport.waitForImagesReady(exportNode);

        const timestamp = window.TierListImageExport.buildTimestampSuffix();
        await window.TierListImageExport.exportElementToJpg(exportNode, {
            filename: `水鬼遠征隊_特殊賽分數表_${timestamp}.jpg`,
            backgroundColor: '#000',
            windowWidth: exportWidth
        });
    } catch (err) {
        console.error('匯出圖片失敗：', err);
        alert(decodeDisplayText('匯出圖片失敗：' + err.message));
    } finally {
        if (exportNode && exportNode.parentNode) {
            exportNode.parentNode.removeChild(exportNode);
        }
        lazyImages.forEach(function (img) {
            img.setAttribute('loading', 'lazy');
        });
        btn.disabled = false;
        btn.textContent = originalText;
    }
}