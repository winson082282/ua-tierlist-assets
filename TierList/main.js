// Google Sheet CSV 網址
const SHEET_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTjV26EfSqCY1ztrkCsPVfj3DkKW9Yz_rlYNsjumSrm72yyZGL6eTc-ETFFymI1s-nthf_FVi2OhP2v/pub?gid=142384709&single=true&output=csv';

// 選項分頁
const FILTER_OPTIONS_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTjV26EfSqCY1ztrkCsPVfj3DkKW9Yz_rlYNsjumSrm72yyZGL6eTc-ETFFymI1s-nthf_FVi2OhP2v/pub?gid=2069717497&single=true&output=csv';
const DECK_DETAILS_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTjV26EfSqCY1ztrkCsPVfj3DkKW9Yz_rlYNsjumSrm72yyZGL6eTc-ETFFymI1s-nthf_FVi2OhP2v/pub?gid=1424029344&single=true&output=csv';
const DECK_EVENTS_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTjV26EfSqCY1ztrkCsPVfj3DkKW9Yz_rlYNsjumSrm72yyZGL6eTc-ETFFymI1s-nthf_FVi2OhP2v/pub?gid=245549481&single=true&output=csv';

// 顏色映射
const colorMap = {
    '紅': 'ua-red',
    '紫': 'ua-purple',
    '藍': 'ua-blue',
    '綠': 'ua-green',
    '黃': 'ua-yellow'
};

function getScoreColorClass(score) {
    const rank = Number(score);
    return Number.isInteger(rank) && rank >= 0 && rank <= 10 ? 'rank-' + rank : '';
}

// 顏色排序順序（分數段內排序用）
const colorOrder = {
    '黃': 0,
    '藍': 1,
    '紫': 2,
    '綠': 3,
    '紅': 4
};

let allCards = []; // 儲存所有牌組資料
let latestScoreEffectiveDate = '';
let seriesNames = new Map();
let activeDetailCard = null;
let detailPageScrollPosition = null;
let detailHistoryFilter = 'all';
let detailHonorsSignature = null;
let detailHonorsRefreshTimer = null;
let appearanceStatistics = { count: 0, max: null, mean: null, byId: new Map() };
let seriesColorAppearanceStatistics = new Map();
const detailSources = {
    details: { label: '參賽明細', url: DECK_DETAILS_URL, columns: ['牌組ID', '日期', '賽事種類', '賽事', '選手(隊伍)', '歷史分數', '名次', '混合牌組'], rows: null, promise: null, error: null },
    events: { label: '事件', url: DECK_EVENTS_URL, columns: ['日期', '事件類型', '範圍', '代碼', '標題', '新分'], rows: null, promise: null, error: null }
};
let imageObserver = null;
let currentSortMode = 'color'; // 'color'：顏色優先；'first'：初彈；'latest'：最新彈；'latestPR'：最新彈(含點卡)
let prioritizeDiffBadge = true; // 是否將有 diff-badge 的卡片排在同分數段最前面

function createSvgElement(tagName, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tagName);
    Object.keys(attributes).forEach(function (name) {
        element.setAttribute(name, attributes[name]);
    });
    return element;
}

function scrollDetailTrendToEnd() {
    requestAnimationFrame(function () {
        const scroller = document.querySelector('.deck-detail-chart-scroll');
        if (scroller) scroller.scrollLeft = scroller.scrollWidth;
    });
}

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
    setupDeckDetailDialog();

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
            seriesNames = new Map(seriesData.options.flatMap(function (option) {
                return option.options || [option];
            }).map(function (option) { return [option.value, option.label]; }));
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

    // 群組倒序顯示；群組內保留試算表的新到舊順序
    Object.entries(groupMap).reverse().forEach(([groupName, options]) => {
        result.push({ label: `發售年度: ${groupName}`, options: options });
    });

    // 再加 ungrouped options
    result.push(...ungroupedOptions);

    return { options: result, indexes: indexes };
}

// --- 從 Google Sheet 讀取卡片資料 ---
async function loadCardsFromSheet() {
    const csvText = await fetchTextWithProgress(SHEET_CSV_URL, 'sheet-csv');
    setLoadingText('卡片資料成功載入，正在解析...');
    const rows = parseCSVObjects(csvText, ['分數', '分數差額', '系列ID', '顏色', '牌組ID', '牌組名稱', '初彈發售日', '最新彈發售日', '最新彈發售日(含點卡)', '生效日期', '超連結', '參賽次數', '冠軍次數', '上位次數', '出場率', '上位率', '相關影片']);
    const effectiveDateKeys = rows
        .map(function (row) { return row['生效日期']; })
        .filter(Boolean)
        .map(detailDateKey);
    if (effectiveDateKeys.length) {
        const latestDateKey = Math.max.apply(null, effectiveDateKeys);
        const year = Math.floor(latestDateKey / 10000);
        const month = Math.floor((latestDateKey % 10000) / 100);
        const day = latestDateKey % 100;
        latestScoreEffectiveDate = year + '/' + String(month).padStart(2, '0') + '/' + String(day).padStart(2, '0');
    }
    const cards = [];
    const imgurl = 'https://cdn.jsdelivr.net/gh/winson082282/ua-tierlist-assets@main/DeckIcon/webp-150/';

    for (const fields of rows) {
        const score = parseInt(fields['分數'], 10);
        const id = fields['牌組ID'];
        if (isNaN(score) || !id) continue;

        cards.push({
            id,
            name: fields['牌組名稱'] || id,
            score,
            color: fields['顏色'],
            series: fields['系列ID'],
            diff: fields['分數差額'],
            src: imgurl + id + '.webp',
            href: fields['超連結'] || null,
            statistics: [fields['參賽次數'], fields['冠軍次數'], fields['上位次數'], fields['出場率'], fields['上位率']],
            videos: fields['相關影片'],
            firstReleaseDate: fields['初彈發售日'],
            latestReleaseDate: fields['最新彈發售日'],
            latestReleaseDateWithPR: fields['最新彈發售日(含點卡)']
        });
    }
    appearanceStatistics = calculateAppearanceStatistics(cards);
    seriesColorAppearanceStatistics = calculateSeriesColorAppearanceStatistics(cards);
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

function parseCSVObjects(text, requiredColumns, optionalColumns = []) {
    const records = [];
    let row = [];
    let field = '';
    let quoted = false;
    let afterQuote = false;
    text = text.replace(/^\uFEFF/, '');

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"' && text[i + 1] === '"') {
                field += '"';
                i++;
            } else if (ch === '"') {
                quoted = false;
                afterQuote = true;
            } else {
                field += ch;
            }
        } else if (ch === '"' && field === '' && !afterQuote) {
            quoted = true;
        } else if (ch === ',' || ch === '\n' || ch === '\r') {
            row.push(field);
            field = '';
            afterQuote = false;
            if (ch !== ',') {
                if (ch === '\r' && text[i + 1] === '\n') i++;
                if (row.some(function (value) { return value.trim() !== ''; })) records.push(row);
                row = [];
            }
        } else if (afterQuote || ch === '"') {
            throw new Error('CSV 引號格式錯誤。');
        } else {
            field += ch;
        }
    }
    if (quoted) throw new Error('CSV 引號未結束。');
    row.push(field);
    if (row.some(function (value) { return value.trim() !== ''; })) records.push(row);
    if (!records.length) throw new Error('CSV 缺少表頭。');

    const headers = records.shift().map(function (value) { return value.trim(); });
    const columns = requiredColumns.concat(optionalColumns);
    const indexes = columns.map(function (column, columnIndex) {
        const index = headers.indexOf(column);
        if ((index < 0 && columnIndex < requiredColumns.length) ||
            (index >= 0 && headers.indexOf(column, index + 1) !== -1)) {
            throw new Error('CSV 欄位缺少或重複：' + column);
        }
        return index;
    });
    return records.map(function (values, index) {
        if (values.length !== headers.length) throw new Error('CSV 第 ' + (index + 2) + ' 筆欄位數不符。');
        const result = {};
        columns.forEach(function (column, i) {
            if (indexes[i] >= 0) result[column] = values[indexes[i]].trim();
        });
        return result;
    });
}

function detailDateKey(value) {
    const match = /^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/.exec(value);
    if (!match) throw new Error('日期格式錯誤：' + value);
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
        throw new Error('日期無效：' + value);
    }
    return year * 10000 + month * 100 + day;
}

function safeHttpUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch (error) {
        return null;
    }
}

function loadDetailSource(key) {
    const source = detailSources[key];
    if (source.rows) return Promise.resolve(source.rows);
    if (source.promise) return source.promise;
    source.error = null;
    source.promise = fetch(source.url).then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.text();
    }).then(function (text) {
        const rows = parseCSVObjects(text, source.columns);
        rows.forEach(function (row, index) {
            try {
                row.dateKey = detailDateKey(row['日期']);
            } catch (error) {
                throw new Error('第 ' + (index + 2) + ' 筆：' + error.message);
            }
        });
        source.rows = rows;
        return rows;
    }).catch(function (error) {
        source.error = error;
        console.error(source.label + '載入失敗：', error);
        throw error;
    }).finally(function () {
        source.promise = null;
    });
    return source.promise;
}

function setDetailText(element, text) {
    element.textContent = decodeDisplayText(text);
}

function detailPercentage(value) {
    const match = /^\s*(\d+(?:\.\d+)?)\s*%\s*$/.exec(value == null ? '' : String(value));
    const number = match ? Number(match[1]) : NaN;
    return Number.isFinite(number) && number <= 100 ? number : null;
}

function detailRingIcon(state) {
    const outerPaths = [
        'M12 1C13 9 22 12 22 23C22 30 17.5 34 12 34C6.5 34 2 30 2 23C2 16 7 13 9 6C10 9 11 10 12 1Z',
        'M12 3C12 10 21 13 21 23C21 30 17 34 12 34C7 34 3 30 3 23C3 17 8 14 11 8C11.5 10 12 9 12 3Z',
        'M12 0C14 8 22 11 22 22C22 30 18 34 12 34C6 34 2 30 2 22C2 15 6 12 8 5C10 8 11 8 12 0Z'
    ];
    const innerPaths = [
        'M12 14C13 19 17 21 17 27C17 31 15 33 12 33C9 33 7 31 7 27C7 22 11 20 12 14Z',
        'M12 16C12 20 16 22 16 27C16 31 14 33 12 33C10 33 8 31 8 27C8 23 11 21 12 16Z',
        'M12 13C14 18 18 21 18 27C18 31 15 33 12 33C9 33 6 31 6 27C6 21 10 19 12 13Z'
    ];
    if (state === 'cool' || state === 'low-sample' || state === 'unknown') {
        return '<svg width="16" height="23" viewBox="0 0 24 34" aria-hidden="true">' +
            '<path d="' + outerPaths[0] + '" fill="none" stroke="#667085" stroke-width="2" stroke-linejoin="round"' +
            (state === 'low-sample' ? ' stroke-dasharray="3 3"' : '') + '/>' +
            (state === 'cool' ? '<circle class="deck-detail-ring-cooling-ember" cx="12" cy="28.5" r="2.4" fill="#ff9d2e"/>' : '') +
            '</svg>';
    }

    const reducedMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function animate(paths, duration) {
        return reducedMotion ? '' : '<animate attributeName="d" dur="' + duration +
            's" repeatCount="indefinite" values="' + paths[0] + ';' + paths[1] + ';' +
            paths[2] + ';' + paths[0] + '"/>';
    }
    const scale = state === 'hot' ? 1 : 1.6;
    const width = state === 'hot' ? 20 : 15;
    const height = state === 'hot' ? 28 : 21;
    return '<svg width="' + width + '" height="' + height + '" viewBox="0 0 24 34" aria-hidden="true">' +
        '<defs><linearGradient id="deck-detail-flame-outer" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#ffd23f"/><stop offset="1" stop-color="#ff3d1a"/></linearGradient>' +
        '<linearGradient id="deck-detail-flame-inner" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#fffbe0"/><stop offset="1" stop-color="#ffb000"/></linearGradient></defs>' +
        '<path fill="url(#deck-detail-flame-outer)" d="' + outerPaths[0] + '">' +
        animate(outerPaths, 0.85 * scale) + '</path>' +
        '<path fill="url(#deck-detail-flame-inner)" d="' + innerPaths[0] + '">' +
        animate(innerPaths, 0.6 * scale) + '</path></svg>';
}

function detailRingEmbers() {
    let embers = '';
    for (let index = 0; index < 9; index++) {
        const angle = (-75 + index * 18.75) * Math.PI / 180;
        embers += '<i class="deck-detail-ring-ember" style="left:' +
            (50 + 54 * Math.sin(angle) - 2.5).toFixed(1) + 'px;top:' +
            (50 - 54 * Math.cos(angle) - 2.5).toFixed(1) + 'px;--dx:' +
            (Math.sin(angle) * 14).toFixed(1) + 'px;--t:' + (1.4 + (index % 3) * 0.4) +
            's;--d:-' + (index * 0.23).toFixed(2) + 's"></i>';
    }
    return embers;
}

function calculateAppearanceStatistics(cards) {
    const valid = cards.map(function (card) {
        return { id: card.id, rate: detailPercentage(card.statistics && card.statistics[3]) };
    }).filter(function (item) { return item.rate !== null; });
    valid.sort(function (a, b) { return b.rate - a.rate; });
    const byId = new Map();
    let sum = 0;
    valid.forEach(function (item, index) {
        sum += item.rate;
        const rank = index > 0 && item.rate === valid[index - 1].rate
            ? byId.get(valid[index - 1].id).rank : index + 1;
        byId.set(item.id, { rate: item.rate, rank: rank });
    });
    return {
        count: valid.length,
        max: valid.length ? valid[0].rate : null,
        mean: valid.length ? sum / valid.length : null,
        byId: byId
    };
}

function calculateSeriesColorAppearanceStatistics(cards) {
    const statistics = new Map();

    cards.forEach(function (card) {
        const raw = card.statistics && card.statistics[0];
        const text = raw == null ? '' : String(decodeDisplayText(raw)).trim();
        if (!text || !/^\d+$/.test(text)) return;

        const count = Number(text);
        if (!Number.isSafeInteger(count) || !card.series || !card.color) return;

        const series = String(card.series).trim();
        const color = String(card.color).trim();
        if (!series || !color) return;

        let item = statistics.get(series);
        if (!item) {
            item = { total: 0, colors: new Map() };
            statistics.set(series, item);
        }
        item.total += count;
        item.colors.set(color, (item.colors.get(color) || 0) + count);
    });

    statistics.forEach(function (item) {
        const colors = new Map();
        item.colors.forEach(function (count, color) {
            colors.set(color, {
                count: count,
                ratio: item.total > 0 ? count / item.total : null
            });
        });
        item.colors = colors;
    });

    return statistics;
}

function formatSeriesColorPercentage(ratio) {
    const percentage = ratio * 100;
    return (Math.abs(percentage - Math.round(percentage)) < 0.05
        ? Math.round(percentage).toFixed(0)
        : percentage.toFixed(1)) + '%';
}

function createSeriesColorAppearance(card) {
    const section = document.createElement('section');
    section.className = 'deck-detail-series-colors';
    section.setAttribute('aria-label', '系列顏色出場比例');
    const heading = document.createElement('div');
    heading.className = 'deck-detail-series-colors-heading';
    setDetailText(heading, '同系列各顏色的參賽占比');
    const bar = document.createElement('div');
    bar.className = 'deck-detail-series-colors-bar';
    bar.setAttribute('role', 'img');
    section.append(heading, bar);

    const series = seriesColorAppearanceStatistics.get(card.series);
    const colors = series && series.total > 0
        ? Array.from(series.colors.entries())
            .filter(function (entry) {
                return entry[1].count > 0 && Number.isFinite(entry[1].ratio);
            })
            .sort(function (a, b) {
                return (colorOrder[a[0]] ?? 999) - (colorOrder[b[0]] ?? 999);
            })
        : [];

    if (!colors.length) {
        bar.classList.add('is-empty');
        bar.setAttribute('aria-label', '此系列尚無有效參賽資料');
        const empty = document.createElement('p');
        empty.className = 'deck-detail-series-colors-empty';
        setDetailText(empty, '此系列尚無有效參賽資料');
        section.appendChild(empty);
        return section;
    }

    const legend = document.createElement('div');
    legend.className = 'deck-detail-series-colors-legend';
    const descriptions = [];
    colors.forEach(function (entry) {
        const color = entry[0];
        const item = entry[1];
        const percentage = formatSeriesColorPercentage(item.ratio);
        const label = color + ' ' + percentage + '（' + item.count + '次）';
        const segment = document.createElement('span');
        segment.className = 'deck-detail-series-colors-segment ' + (colorMap[color] || '');
        segment.style.width = item.ratio * 100 + '%';
        segment.title = label;
        segment.setAttribute('aria-hidden', 'true');
        bar.appendChild(segment);
        descriptions.push(label);

        const legendItem = document.createElement('span');
        legendItem.className = 'deck-detail-series-colors-legend-item';
        const swatch = document.createElement('i');
        swatch.className = (colorMap[color] || '');
        swatch.setAttribute('aria-hidden', 'true');
        const legendText = document.createElement('span');
        setDetailText(legendText, label);
        legendItem.append(swatch, legendText);
        legend.appendChild(legendItem);
    });
    bar.setAttribute('aria-label', descriptions.join('；'));
    section.appendChild(legend);
    return section;
}

function renderDetailAppearance(card) {
    const container = document.getElementById('deck-detail-appearance');
    container.replaceChildren();
    const item = appearanceStatistics.byId.get(card.id);
    const summary = document.createElement('div');
    summary.className = 'deck-detail-appearance-summary';
    const currentGroup = document.createElement('div');
    currentGroup.className = 'deck-detail-appearance-current-group';
    const current = document.createElement('strong');
    current.className = 'deck-detail-appearance-value';
    const raw = card.statistics && card.statistics[3];
    setDetailText(current, raw || '—');
    currentGroup.appendChild(current);
    let colorAppearanceRendered = false;
    if (item) {
        const high = (appearanceStatistics.mean + appearanceStatistics.max) / 2;
        const low = appearanceStatistics.mean / 2;
        const tag = document.createElement('span');
        tag.className = 'deck-detail-appearance-tag';
        setDetailText(tag, item.rate > high ? '熱門' :
            (item.rate >= appearanceStatistics.mean ? '常見' : (item.rate >= low ? '稀有' : '極罕見')));
        currentGroup.appendChild(tag);
    }
    summary.appendChild(currentGroup);
    if (item) {
        const currentPosition = appearanceStatistics.max ? item.rate / appearanceStatistics.max * 100 : 0;
        const meanPosition = appearanceStatistics.max ? appearanceStatistics.mean / appearanceStatistics.max * 100 : 0;
        const ranking = document.createElement('span');
        ranking.className = 'deck-detail-appearance-ranking';
        setDetailText(ranking, '第 ' + item.rank + ' 名（前 ' +
            Math.round(item.rank / appearanceStatistics.count * 100) + '%），共 ' +
            appearanceStatistics.count + ' 副');
        summary.appendChild(ranking);
        container.appendChild(summary);
        const bar = document.createElement('div');
        bar.className = 'deck-detail-appearance-bar';
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', decodeDisplayText('出場率 ' + raw + '，最高 ' +
            appearanceStatistics.max.toFixed(2) + '%，平均 ' + appearanceStatistics.mean.toFixed(2) + '%'));
        const fill = document.createElement('div');
        fill.className = 'deck-detail-appearance-fill';
        fill.style.width = currentPosition + '%';
        const mean = document.createElement('div');
        mean.className = 'deck-detail-appearance-mean';
        mean.style.left = meanPosition + '%';
        bar.append(fill, mean);
        const scale = document.createElement('div');
        scale.className = 'deck-detail-appearance-scale';
        const meanText = document.createElement('span');
        meanText.className = 'deck-detail-appearance-average';
        setDetailText(meanText, '直線是平均 ' + appearanceStatistics.mean.toFixed(2) + '%');
        const maxText = document.createElement('span');
        maxText.className = 'deck-detail-appearance-maximum';
        setDetailText(maxText, '滿格是最高 ' + appearanceStatistics.max.toFixed(2) + '%');
        scale.append(meanText, maxText);
        container.append(bar, scale, createSeriesColorAppearance(card));
        colorAppearanceRendered = true;
    } else {
        container.appendChild(summary);
    }
    if (!colorAppearanceRendered) container.appendChild(createSeriesColorAppearance(card));
    const note = document.createElement('p');
    if (!appearanceStatistics.count) {
        setDetailText(note, '全體牌組暫無有效出場率資料。');
    } else if (!item) {
        setDetailText(note, raw ? '此牌組出場率無效或不在比較資料中。' : '此牌組尚無出場率資料。');
    }
    if (note.textContent) container.appendChild(note);
}

function renderDetailStats(card) {
    const statistics = card.statistics || [];
    const value = function (index) {
        return statistics[index] == null || statistics[index] === '' ? '—' : statistics[index];
    };
    const rate = value(4);
    const match = /^\s*(\d+(?:\.\d+)?)\s*%\s*$/.exec(rate);
    const percentage = match ? Number(match[1]) : NaN;
    const validRate = Number.isFinite(percentage) && percentage <= 100;
    const ring = document.getElementById('deck-detail-ring');
    const participantsMatch = /^\s*(\d+)\s*$/.exec(decodeDisplayText(value(0)));
    const participants = participantsMatch ? Number(participantsMatch[1]) : NaN;
    const state = Number.isFinite(participants) && participants < 2 ? 'low-sample' :
        (!Number.isFinite(participants) || !validRate ? 'unknown' :
            (percentage >= 50 ? 'hot' : (percentage >= 25 ? 'warm' : 'cool')));
    ['hot', 'warm', 'cool', 'low-sample', 'unknown'].forEach(function (name) {
        ring.classList.remove('is-' + name);
    });
    ring.classList.add('is-' + state);
    ring.querySelectorAll('.deck-detail-ring-ember').forEach(function (ember) { ember.remove(); });
    if (state === 'hot') ring.insertAdjacentHTML('afterbegin', detailRingEmbers());
    ring.style.setProperty('--rate', validRate ? percentage + '%' : '0%');
    document.getElementById('deck-detail-ring-icon').innerHTML = detailRingIcon(state);
    setDetailText(document.getElementById('deck-detail-placement-rate'), rate);
    const temperatureTag = document.getElementById('deck-detail-temperature-tag');
    const temperatureLabels = { hot: '火熱', warm: '升溫中', cool: '平穩', 'low-sample': '樣本少', unknown: '資料不足' };
    temperatureTag.className = 'deck-detail-temperature-tag is-' + state;
    setDetailText(temperatureTag, temperatureLabels[state]);
    setDetailText(document.getElementById('deck-detail-participations'), value(0));
    setDetailText(document.getElementById('deck-detail-champions'), value(1));
    setDetailText(document.getElementById('deck-detail-placements'), value(2));
    const statsSummary = document.getElementById('deck-detail-stats-summary');
    const warnings = [];
    if (!Number.isFinite(participants) && value(0) !== '—') warnings.push('參賽次數資料無效。');
    if (!validRate && rate !== '—') warnings.push('上位率資料無效，無法繪製圓環。');
    setDetailText(statsSummary, warnings.join(' '));
    statsSummary.hidden = warnings.length === 0;

    const chart = document.getElementById('deck-detail-chart');
    chart.replaceChildren();
    const sources = detailSources;
    const messages = [];
    const entries = [];
    let omittedGames = 0;
    let omittedEvents = 0;
    function number(value) {
        const raw = String(value == null ? '' : value).trim();
        return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) && Number.isFinite(Number(raw)) ? Number(raw) : null;
    }
    if (sources.details.rows) {
        sources.details.rows.forEach(function (row, index) {
            if (row['牌組ID'] !== card.id) return;
            const score = number(row['歷史分數']);
            if (score === null) omittedGames++;
            else entries.push({ type: 'game', row: row, score: score, index: index });
        });
    } else {
        messages.push(sources.details.error ? '參賽明細載入失敗，無法顯示參賽點。' : '正在載入參賽明細…');
    }
    if (sources.events.rows) {
        sources.events.rows.forEach(function (row, index) {
            const matches = (row['範圍'] === '牌組' && row['代碼'] === card.id) ||
                (row['範圍'] === '系列' && row['代碼'] === card.series);
            if (!matches) return;
            const initial = row['事件類型'] === '\u521d\u59cb\u8a55\u5206';
            const change = row['事件類型'] === '\u5206\u6578\u7570\u52d5';
            if (!initial && !change) {
                entries.push({ type: 'event', row: row, score: null, index: index });
                return;
            }
            const score = number(row['新分']);
            const deltaMatch = change && /(?:^|\s)([+-]\d+(?:\.\d+)?|\u00b10)\s*$/.exec(row['標題']);
            const delta = deltaMatch ? (deltaMatch[1] === '\u00b10' ? 0 : Number(deltaMatch[1])) : null;
            if (score === null || (change && (delta === null || !Number.isFinite(delta) ||
                !Number.isFinite(score - delta)))) {
                omittedEvents++;
                return;
            }
            entries.push({ type: initial ? 'initial' : 'change', row: row, score: score, delta: delta, index: index });
        });
    } else {
        messages.push(sources.events.error ? '事件載入失敗，無法顯示事件標記。' : '正在載入分數事件…');
    }
    entries.sort(function (a, b) {
        return a.row.dateKey - b.row.dateKey ||
            (a.type === 'game' ? 1 : 0) - (b.type === 'game' ? 1 : 0) || a.index - b.index;
    });
    const initialScoreEntry = entries.find(function (entry) { return entry.type === 'initial'; });
    const firstScoreEntry = initialScoreEntry ||
        entries.find(function (entry) { return entry.type !== 'event'; });
    let currentScore = null;
    entries.forEach(function (entry) {
        if (entry.type === 'event') {
            entry.score = currentScore !== null ? currentScore :
                (firstScoreEntry ? (firstScoreEntry.type === 'change' ?
                    firstScoreEntry.score - firstScoreEntry.delta : firstScoreEntry.score) : null);
        } else {
            currentScore = entry.score;
        }
    });
    if (omittedGames) messages.push(omittedGames + ' 筆參賽紀錄缺少有效歷史分數，未列入走勢圖。');
    if (omittedEvents) messages.push(omittedEvents + ' 筆分數事件資料無效，未列入走勢圖。');
    if (!entries.length) {
        if (!messages.length) messages.push('暫無參賽或事件紀錄。');
        messages.forEach(function (text) {
            const message = document.createElement('p');
            setDetailText(message, text);
            chart.appendChild(message);
        });
        return;
    }

    function resultLevel(row) {
        if (!row || !row['名次'] || row['名次'] === '\u53c3\u8cfd') return 0;
        return row['名次'] === '\u51a0\u8ecd' ? 2 : 1;
    }
    const mergedEntries = [];
    const mergedGames = new Map();
    entries.forEach(function (entry) {
        if (entry.type !== 'game') {
            mergedEntries.push(entry);
            return;
        }
        if (!entry.row['賽事']) {
            mergedEntries.push(Object.assign({}, entry, {
                members: [entry],
                resultLevel: resultLevel(entry.row)
            }));
            return;
        }
        const key = entry.row.dateKey + '\u001f' + entry.row['賽事'];
        const existing = mergedGames.get(key);
        if (!existing) {
            const merged = Object.assign({}, entry, {
                members: [entry],
                resultLevel: resultLevel(entry.row),
                hasPure: !entry.row['混合牌組']
            });
            mergedEntries.push(merged);
            mergedGames.set(key, merged);
            return;
        }
        const isPure = !entry.row['混合牌組'];
        if (isPure && !existing.hasPure) {
            existing.score = entry.score;
            existing.hasPure = true;
        } else if (isPure || !existing.hasPure) {
            existing.score = Math.max(existing.score, entry.score);
        }
        existing.members.push(entry);
        if (resultLevel(entry.row) > existing.resultLevel) {
            existing.row = entry.row;
            existing.index = entry.index;
            existing.resultLevel = resultLevel(entry.row);
        }
    });

    const PRE_END_DATE_KEY = 20260630;
    const FIRST_MONTH = 202607;
    const ENTRY_WIDTH = 28;
    const EMPTY_MONTH_WIDTH = 34;
    const preEntries = mergedEntries.filter(function (entry) { return entry.row.dateKey <= PRE_END_DATE_KEY; });
    const postEntries = mergedEntries.filter(function (entry) { return entry.row.dateKey > PRE_END_DATE_KEY; });
    const monthValue = function (dateKey) {
        return Math.floor(dateKey / 100);
    };
    const monthLabel = function (value) {
        const year = Math.floor(value / 100);
        const month = value % 100;
        return year + '/' + month + '月';
    };
    const monthNumber = function (value) {
        return Math.floor(value / 100) * 12 + value % 100 - 1;
    };
    const monthFromNumber = function (value) {
        const year = Math.floor(value / 12);
        return year * 100 + (value - year * 12) + 1;
    };
    const scores = entries.reduce(function (values, entry) {
        if (entry.type === 'event') return values;
        values.push(entry.score);
        if (entry.type === 'change') values.push(entry.score - entry.delta);
        return values;
    }, []);
    const min = scores.length ? Math.min.apply(null, scores) : 0;
    const max = scores.length ? Math.max.apply(null, scores) : 0;
    const firstInteger = Math.ceil(min);
    const lastInteger = Math.floor(max);
    const integerCount = Math.max(0, lastInteger - firstInteger + 1);
    const showIntegerTicks = Number.isSafeInteger(firstInteger) && Number.isSafeInteger(lastInteger) &&
        integerCount <= 1000;
    if (!showIntegerTicks) messages.push('分數範圍過大，僅顯示最高與最低刻度。');
    const ticks = scores.length ? [max] : [];
    if (showIntegerTicks) {
        for (let score = lastInteger; score >= firstInteger; score--) {
            if (score !== max && score !== min) ticks.push(score);
        }
    }
    if (min !== max) ticks.push(min);
    const plotHeight = showIntegerTicks ? Math.max(68, (max - min) * 16) : 68;
    const yForScore = function (score) {
        return !scores.length || score === null || max === min ? 62 :
            28 + (max - score) * plotHeight / (max - min);
    };
    const sections = [];
    if (preEntries.length) {
        sections.push({
            kind: 'pre',
            entries: preEntries,
            count: preEntries.length,
            width: Math.max(EMPTY_MONTH_WIDTH, preEntries.length * ENTRY_WIDTH)
        });
    }
    if (postEntries.length) {
        const lastMonth = monthValue(postEntries[postEntries.length - 1].row.dateKey);
        for (let value = monthNumber(FIRST_MONTH); value <= monthNumber(lastMonth); value++) {
            const month = monthFromNumber(value);
            const monthEntries = postEntries.filter(function (entry) {
                return monthValue(entry.row.dateKey) === month;
            });
            sections.push({
                kind: 'month',
                value: month,
                entries: monthEntries,
                count: monthEntries.length,
                width: Math.max(EMPTY_MONTH_WIDTH, monthEntries.length * ENTRY_WIDTH)
            });
        }
    }
    if (!sections.length) {
        if (!messages.length) messages.push('暫無可顯示的分數走勢資料。');
        messages.forEach(function (text) {
            const message = document.createElement('p');
            setDetailText(message, text);
            chart.appendChild(message);
        });
        return;
    }
    const layoutWidth = Math.max(280, chart.clientWidth - 26);
    const baseWidth = sections.reduce(function (total, section) { return total + section.width; }, 0);
    const extraWidth = Math.max(0, layoutWidth - baseWidth);
    sections.forEach(function (section) {
        section.width += sections.length ? extraWidth / sections.length : 0;
    });
    const width = sections.reduce(function (total, section) { return total + section.width; }, 0);
    const coords = new Map();
    let sectionX = 0;
    sections.forEach(function (section) {
        section.x = sectionX;
        section.entries.forEach(function (entry, index) {
            const cellWidth = section.width / section.entries.length;
            coords.set(entry, {
                x: section.x + (index + 0.5) * cellWidth,
                y: yForScore(entry.score),
                sectionX: section.x
            });
        });
        sectionX += section.width;
    });
    const labelY = mergedEntries.reduce(function (bottom, entry) {
        const coord = coords.get(entry);
        return entry.type === 'change' && entry.delta < 0 && coord ?
            Math.max(bottom, coord.y + 34) : bottom;
    }, (max === min ? 62 : 28 + plotHeight) + 25);
    const chartHeight = labelY + 3;
    const layout = document.createElement('div');
    layout.className = 'deck-detail-chart-layout';
    const axis = createSvgElement('svg', {
        class: 'deck-detail-chart-axis',
        viewBox: '0 0 26 ' + chartHeight,
        width: '26',
        height: chartHeight,
        'aria-hidden': 'true'
    });
    ticks.forEach(function (score) {
        const y = yForScore(score);
        const text = createSvgElement('text', {
            class: 'deck-detail-trend-grid-label',
            x: '2', y: y + 3,
            'font-size': '10', fill: '#667085'
        });
        setDetailText(text, score);
        axis.appendChild(text);
    });
    const scroller = document.createElement('div');
    scroller.className = 'deck-detail-chart-scroll';
    scroller.tabIndex = 0;
    scroller.setAttribute('aria-label', '歷史分數走勢，可左右捲動');
    const svg = createSvgElement('svg', {
        class: 'deck-detail-chart-plot',
        viewBox: '0 0 ' + width + ' ' + chartHeight,
        width: width,
        height: chartHeight,
        role: 'img',
        'aria-label': decodeDisplayText('歷史分數走勢，由舊到新。' + mergedEntries.map(function (entry) {
            const members = entry.members || [entry];
            return entry.row['日期'] + ' ' + (entry.type === 'game' ?
                entry.score + '分 ' + (entry.row['名次'] || '參賽') :
                (entry.type === 'event' ? '事件 ' + entry.row['標題'] :
                    entry.row['標題'] + ' 分數：' + entry.score)) +
                (members.length > 1 ? '，同賽事共 ' + members.length + ' 副' : '');
        }).join('；'))
    });
    ticks.forEach(function (score) {
        const y = yForScore(score);
        const gridLine = createSvgElement('line', {
            class: 'deck-detail-trend-grid-line',
            x1: '0', x2: width,
            y1: y, y2: y,
            stroke: '#e3e6ec',
            'stroke-dasharray': '3 3'
        });
        svg.appendChild(gridLine);
    });
    sections.forEach(function (section) {
        if (section.kind === 'pre') {
            const background = createSvgElement('rect', {
                class: 'deck-detail-trend-pre-background',
                x: section.x, y: 0, width: section.width, height: labelY - 1,
                rx: '6', fill: '#f3f4f6'
            });
            svg.appendChild(background);
            const preLabel = createSvgElement('text', {
                x: section.x + section.width / 2, y: 13,
                'text-anchor': 'middle', 'font-size': '10', fill: '#667085'
            });
            setDetailText(preLabel, '◂ 開站前');
            svg.appendChild(preLabel);
            const preDateLabel = createSvgElement('text', {
                x: section.x + section.width / 2, y: labelY - 3,
                'text-anchor': 'middle', 'font-size': '10', fill: '#667085'
            });
            setDetailText(preDateLabel, '~ 2026/7月');
            svg.appendChild(preDateLabel);
        }
        const divider = createSvgElement('line', {
            class: 'deck-detail-trend-month-line',
            x1: section.x, x2: section.x, y1: 0, y2: labelY - 5,
            stroke: '#e3e6ec', 'stroke-dasharray': '3 3',
            'data-trend-section': section.kind === 'pre' ? 'pre' : monthLabel(section.value),
            'data-entry-count': section.count, 'data-section-width': section.width
        });
        svg.appendChild(divider);
        if (section.kind === 'month') {
            const label = createSvgElement('text', {
                class: 'deck-detail-trend-month-label',
                x: section.x + 3, y: labelY,
                'font-size': '10', fill: '#667085'
            });
            setDetailText(label, (section.value % 100) + '月');
            svg.appendChild(label);
        }
    });
    let path = '';
    let previous = null;
    let inconsistent = 0;
    mergedEntries.forEach(function (entry) {
        const coord = coords.get(entry);
        if (!coord || !Number.isFinite(entry.score)) return;
        const x = coord.x;
        const before = entry.type === 'change' ? entry.score - entry.delta : entry.score;
        if (previous === null) {
            path += ' M' + coord.sectionX + ',' + yForScore(before) + ' H' + x;
        } else if (Math.abs(previous - before) > 1e-9) {
            if (previous !== null) inconsistent++;
            path += ' M' + x + ',' + yForScore(before);
        } else {
            path += ' H' + x;
        }
        if (entry.type === 'change') path += ' V' + coord.y;
        previous = entry.score;
    });
    if (inconsistent) messages.push(inconsistent + ' 處分數紀錄不連續，走勢線已中斷。');
    const line = createSvgElement('path', {
        class: 'deck-detail-trend-line',
        d: path.trim(),
        fill: 'none',
        stroke: '#e3e6ec',
        'stroke-width': '2'
    });
    svg.appendChild(line);
    const trendDetail = document.createElement('p');
    trendDetail.className = 'deck-detail-trend-detail';
    trendDetail.hidden = true;
    trendDetail.setAttribute('aria-live', 'polite');
    mergedEntries.forEach(function (entry) {
        const coord = coords.get(entry);
        if (!coord) return;
        const x = coord.x;
        const y = coord.y;
        const members = entry.members || [entry];
        const group = createSvgElement('g');
        const title = createSvgElement('title');
        const titleText = entry.row['日期'] + '　' + (entry.type === 'game' ?
            entry.score + '分　' + (entry.row['名次'] || '參賽') :
            (entry.type === 'event' ? '事件　' + entry.row['標題'] :
                entry.row['標題'] + '　分數：' + entry.score));
        setDetailText(title, titleText + (members.length > 1 ? '　共 ' + members.length + ' 副' : ''));
        group.appendChild(title);
        if (entry.type === 'game') {
            if (entry.resultLevel > 0) {
                const champion = entry.row['名次'] === '\u51a0\u8ecd';
                const scale = champion ? 0.75 : 0.95;
                const centerX = 12;
                const centerY = champion ? 12.5 : 10;
                const marker = createSvgElement('path', {
                    class: (champion ? 'deck-detail-trend-trophy ' : 'deck-detail-trend-star ') +
                        (champion ? 'is-champion' : 'is-placed'),
                    d: champion
                        ? 'M5 3h14v2h3v4c0 2.76-2.24 5-5 5h-.35A6.002 6.002 0 0 1 13 17.92V20h4v2H7v-2h4v-2.08A6.002 6.002 0 0 1 7.35 14H7c-2.76 0-5-2.24-5-5V5h3V3zm0 4H4v2c0 1.65 1.35 3 3 3V7H5zm14 0h-2v5c1.65 0 3-1.35 3-3V7h-1z'
                        : 'M12 2c.6 4.8 3.2 7.4 8 8-4.8.6-7.4 3.2-8 8-.6-4.8-3.2-7.4-8-8 4.8-.6 7.4-3.2 8-8z',
                    transform: 'translate(' + (x - centerX * scale) + ' ' +
                        (y - centerY * scale) + ') scale(' + scale + ')'
                });
                group.appendChild(marker);
            } else {
                const circle = createSvgElement('circle', {
                    cx: x, cy: y, r: '6', class: 'is-participated' +
                        (members.every(function (member) { return member.row['混合牌組']; }) ?
                            ' is-mixed-participated' : '')
                });
                group.appendChild(circle);
            }
            if (members.length > 1) {
                members.slice().sort(function (a, b) {
                    return resultLevel(b.row) - resultLevel(a.row) ||
                        Number(!!a.row['混合牌組']) - Number(!!b.row['混合牌組']);
                }).forEach(function (member, index) {
                    const level = resultLevel(member.row);
                    const mixed = !!member.row['混合牌組'];
                    const dot = createSvgElement('circle', {
                        class: 'deck-detail-trend-combined-dot ' +
                            (level === 2 ? 'is-champion' : (level === 1 ? 'is-placed' :
                                'is-participated' + (mixed ? ' is-mixed-participated' : ''))) +
                            (mixed ? ' is-mixed-result' : ''),
                        cx: x + (index - (members.length - 1) / 2) * 8,
                        cy: y + 14,
                        r: '3'
                    });
                    group.appendChild(dot);
                });
            }
        } else if (entry.type === 'event') {
            const diamond = createSvgElement('polygon', {
                class: 'deck-detail-trend-event-point',
                points: x + ',' + (y - 6) + ' ' + (x + 6) + ',' + y + ' ' +
                    x + ',' + (y + 6) + ' ' + (x - 6) + ',' + y
            });
            group.appendChild(diamond);
        } else if (entry.type === 'initial') {
            const pole = createSvgElement('line', {
                x1: x, x2: x, y1: y, y2: y - 18,
                stroke: '#b36e00', 'stroke-width': '2'
            });
            const flag = createSvgElement('rect', {
                class: 'deck-detail-trend-flag',
                x: x, y: y - 18, width: '10', height: '8', fill: '#b36e00'
            });
            group.append(pole, flag);
        } else {
            const color = entry.delta > 0 ? '#c62828' : (entry.delta < 0 ? '#2e7d32' : '#667085');
            if (entry.delta !== 0) {
                const arrowLine = createSvgElement('line', {
                    x1: x, x2: x, y1: yForScore(entry.score - entry.delta), y2: y,
                    stroke: color, 'stroke-width': '2'
                });
                const direction = entry.delta > 0 ? -1 : 1;
                const arrow = createSvgElement('polygon', {
                    class: 'deck-detail-trend-arrow',
                    fill: color,
                    points: x + ',' + (y + direction * 7) + ' ' +
                        (x - 4) + ',' + y + ' ' + (x + 4) + ',' + y
                });
                group.append(arrowLine, arrow);
            }
            const label = createSvgElement('text', {
                x: x, y: entry.delta < 0 ? y + 20 : y - 11,
                'text-anchor': 'middle', 'font-size': '10', fill: color
            });
            setDetailText(label, entry.delta === 0 ? '±0' : (entry.delta > 0 ? '+' : '') + entry.delta);
            group.appendChild(label);
        }
        const hitTarget = createSvgElement('rect', {
            class: 'deck-detail-trend-hit-target',
            x: x - 14, y: y - 14, width: '28', height: '32',
            fill: 'transparent'
        });
        group.append(hitTarget);
        group.setAttribute('tabindex', '0');
        group.setAttribute('role', 'button');
        group.setAttribute('focusable', 'true');
        group.setAttribute('aria-label', title.textContent + '，前往時間軸紀錄');
        function showEntryDetail() {
            const source = entry.type === 'game' ? 'details' : 'events';
            const indices = new Set(members.map(function (member) { return String(member.index); }));
            const history = document.getElementById('deck-detail-history');
            function matchingItems() {
                return Array.from(history.children).filter(function (item) {
                    return item.dataset.detailSource === source && indices.has(item.dataset.detailIndex);
                });
            }
            let items = matchingItems();
            if (items.length < members.length && detailHistoryFilter !== 'all') {
                detailHistoryFilter = 'all';
                document.querySelectorAll('[data-detail-filter]').forEach(function (button) {
                    button.setAttribute('aria-pressed', String(button.dataset.detailFilter === 'all'));
                });
                renderDetailHistory(card, false);
                items = matchingItems();
            }
            if (items.length !== members.length) {
                setDetailText(trendDetail, '找不到對應的時間軸紀錄。');
                trendDetail.hidden = false;
                console.error('找不到對應的時間軸紀錄：', source, Array.from(indices));
                return;
            }
            history.querySelectorAll('.is-trend-highlight').forEach(function (item) {
                item.classList.remove('is-trend-highlight');
            });
            items.forEach(function (item) {
                void item.offsetWidth;
                item.classList.add('is-trend-highlight');
            });
            const timeline = document.querySelector('.deck-detail-timeline-scroll');
            const detailBody = document.querySelector('.deck-detail-body');
            let targetRect = items[0].getBoundingClientRect();
            const timelineRect = timeline.getBoundingClientRect();
            timeline.scrollTop += targetRect.top - timelineRect.top -
                (timeline.clientHeight - targetRect.height) / 2;
            targetRect = items[0].getBoundingClientRect();
            const bodyRect = detailBody.getBoundingClientRect();
            detailBody.scrollTop += targetRect.top - bodyRect.top -
                (detailBody.clientHeight - targetRect.height) / 2;
        }
        group.addEventListener('click', showEntryDetail);
        group.addEventListener('keydown', function (event) {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                showEntryDetail();
            }
        });
        svg.appendChild(group);
    });
    scroller.appendChild(svg);
    layout.append(scroller, axis);
    chart.append(layout, trendDetail);
    messages.forEach(function (text) {
        const message = document.createElement('p');
        setDetailText(message, text);
        chart.appendChild(message);
    });
    scrollDetailTrendToEnd();
}

function isRecentHonor(dateKey, now = new Date()) {
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const year = Math.floor(dateKey / 10000);
    const month = Math.floor(dateKey / 100) % 100;
    const day = dateKey % 100;
    const age = (today - Date.UTC(year, month - 1, day)) / 86400000;
    return age >= 0 && age < 30;
}

function renderDetailHonors(card, entries, preserveScroll = false) {
    const section = document.getElementById('deck-detail-honors');
    const list = document.getElementById('deck-detail-honors-list');
    const scroll = document.getElementById('deck-detail-honors-scroll');
    const now = new Date();
    const ranks = new Set(['冠軍', '亞軍', '季軍', '殿軍', '四強'].map(decodeDisplayText));
    const honors = entries.filter(function (entry) {
        return entry.type === 'details' && ranks.has(decodeDisplayText(entry.row['名次']));
    }).reverse();
    const signature = JSON.stringify([card.id, honors.map(function (entry) {
        const row = entry.row;
        return [row['日期'], row['賽事種類'], row['選手(隊伍)'], row['名次'], isRecentHonor(row.dateKey, now)];
    })]);
    clearTimeout(detailHonorsRefreshTimer);
    detailHonorsRefreshTimer = null;
    if (honors.length) {
        const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        detailHonorsRefreshTimer = setTimeout(function () {
            detailHonorsRefreshTimer = null;
            if (activeDetailCard === card) renderDetailHonors(card, entries, true);
        }, nextDay.getTime() - now.getTime() + 10);
    }
    if (signature === detailHonorsSignature) return;
    detailHonorsSignature = signature;
    const previousScrollLeft = scroll.scrollLeft;
    list.replaceChildren();
    section.hidden = honors.length === 0;
    if (!honors.length) return;

    honors.forEach(function (entry) {
        const row = entry.row;
        const rank = decodeDisplayText(row['名次']);
        const person = decodeDisplayText(row['選手(隊伍)']).trim();
        const match = /^(.*?)\s*(?:\(([^()]*)\)|（([^（）]*)）)\s*$/.exec(person);
        const player = (match ? match[1].trim() : person) || decodeDisplayText('—');
        const team = match ? (match[2] || match[3] || '').trim() : '';
        const kind = decodeDisplayText(row['賽事種類']);
        const kindLabel = kind === decodeDisplayText('雙牌組盲抽賽') ? '雙牌組' :
            (kind === decodeDisplayText('三對三團體賽') ? '三對三' : '店賽');
        const item = document.createElement('li');
        item.className = 'deck-detail-honor' + (rank === decodeDisplayText('冠軍') ? ' is-champion' : '');
        if (isRecentHonor(row.dateKey, now)) {
            item.classList.add('has-new');
            const badge = document.createElement('span');
            badge.className = 'diff-badge diff-new';
            badge.setAttribute('aria-label', decodeDisplayText('近期上位'));
            badge.textContent = decodeDisplayText('NEW');
            item.appendChild(badge);
        }
        const personGroup = document.createElement('div');
        personGroup.className = 'deck-detail-honor-person';
        const icon = document.createElement('span');
        icon.className = 'deck-detail-honor-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = decodeDisplayText(rank === decodeDisplayText('冠軍') ? '🏆' : '✦');
        const names = document.createElement('div');
        names.className = 'deck-detail-honor-names';
        const name = document.createElement('strong');
        name.className = 'deck-detail-honor-name';
        name.style.setProperty('--honor-name-size',
            Math.max(12, 16 - Math.max(0, Array.from(player).length - 6) * 0.5) + 'px');
        name.textContent = player;
        names.appendChild(name);
        if (team) {
            const teamElement = document.createElement('span');
            teamElement.className = 'deck-detail-honor-team';
            const characters = Array.from(team);
            teamElement.textContent = characters.length > 7 ? characters.slice(0, 7).join('') + '...' : team;
            names.appendChild(teamElement);
        }
        personGroup.append(icon, names);
        const result = document.createElement('span');
        result.className = 'deck-detail-honor-result';
        result.textContent = decodeDisplayText(rank + '・' + row['日期'] + ' ' + kindLabel);
        item.append(personGroup, result);
        list.appendChild(item);
    });
    requestAnimationFrame(function () {
        if (activeDetailCard === card && detailHonorsSignature === signature) {
            scroll.scrollLeft = preserveScroll ? previousScrollLeft : scroll.scrollWidth;
        }
    });
}

function renderDetailHistory(card, renderTrend = true) {
    const body = document.getElementById('deck-detail-history');
    const status = document.getElementById('deck-detail-source-status');
    const empty = document.getElementById('deck-detail-history-empty');
    const scroll = document.querySelector('.deck-detail-timeline-scroll');
    body.replaceChildren();
    status.replaceChildren();
    const entries = [];

    Object.keys(detailSources).forEach(function (key) {
        const source = detailSources[key];
        if (!source.rows) {
            const line = document.createElement('p');
            setDetailText(line, source.error ? source.label + '載入失敗。' : '正在載入' + source.label + '…');
            if (source.error) {
                const retry = document.createElement('button');
                retry.type = 'button';
                setDetailText(retry, '重試');
                retry.addEventListener('click', function () { requestDetailSource(key); });
                line.append(' ', retry);
            }
            status.appendChild(line);
            return;
        }
        source.rows.forEach(function (row, index) {
            const matches = key === 'details'
                ? row['牌組ID'] === card.id
                : (row['範圍'] === '牌組' && row['代碼'] === card.id) ||
                    (row['範圍'] === '系列' && row['代碼'] === card.series);
            if (matches) entries.push({ type: key, row: row, index: index });
        });
    });

    const tournamentOrder = new Map();
    const rankOrder = new Map([
        ['冠軍', 0], ['亞軍', 1], ['季軍', 2], ['殿軍', 3], ['四強', 4], ['參賽', 5]
    ]);
    entries.forEach(function (entry) {
        if (entry.type !== 'details') return;
        const key = JSON.stringify([entry.row.dateKey, decodeDisplayText(entry.row['賽事'])]);
        if (!tournamentOrder.has(key)) tournamentOrder.set(key, entry.index);
        entry.tournamentOrder = tournamentOrder.get(key);
        entry.rankOrder = rankOrder.get(decodeDisplayText(entry.row['名次'])) ?? 5;
    });
    entries.sort(function (a, b) {
        const dateOrder = b.row.dateKey - a.row.dateKey;
        if (dateOrder) return dateOrder;
        if (a.type !== b.type) return a.type === 'details' ? -1 : 1;
        if (a.type === 'details') {
            return a.tournamentOrder - b.tournamentOrder ||
                a.rankOrder - b.rankOrder ||
                a.index - b.index;
        }
        return a.index - b.index;
    });
    renderDetailHonors(card, entries);
    const filterCounts = {
        tournaments: entries.filter(function (entry) { return entry.type === 'details'; }).length,
        placed: entries.filter(function (entry) { return entry.type === 'details' && entry.row['名次']; }).length,
        events: entries.filter(function (entry) { return entry.type === 'events'; }).length
    };
    const filterLabels = { tournaments: '賽事', placed: '上位', events: '事件' };
    Object.keys(filterCounts).forEach(function (filter) {
        const button = document.querySelector('[data-detail-filter="' + filter + '"]');
        setDetailText(button, filterLabels[filter] + filterCounts[filter]);
        button.disabled = filterCounts[filter] === 0;
    });
    const visible = entries.filter(function (entry) {
        return detailHistoryFilter === 'all' ||
            (detailHistoryFilter === 'tournaments' && entry.type === 'details') ||
            (detailHistoryFilter === 'placed' && entry.type === 'details' && entry.row['名次']) ||
            (detailHistoryFilter === 'events' && entry.type === 'events');
    });
    visible.forEach(function (entry) {
        const item = document.createElement('li');
        item.dataset.detailSource = entry.type;
        item.dataset.detailIndex = entry.index;
        item.addEventListener('animationend', function (event) {
            if (event.target === item && event.animationName.indexOf('deck-detail-history-highlight') === 0) {
                item.classList.remove('is-trend-highlight');
            }
        });
        const date = document.createElement('time');
        setDetailText(date, entry.row['日期']);
        item.appendChild(date);
        if (entry.type === 'events') {
            const type = entry.row['事件類型'];
            const eventClass = type === '\u5206\u6578\u7570\u52d5' ? 'is-score' :
                (type === '\u65b0\u5f48\u767c\u552e' ? 'is-launch' :
                    (type === '\u521d\u59cb\u8a55\u5206' ? 'is-init' : 'is-other'));
            item.className = 'deck-detail-event ' + eventClass;
            const description = document.createElement('span');
            setDetailText(description, entry.row['標題'] +
                (entry.row['新分'] !== '' ? '　分數：' + entry.row['新分'] : ''));
            item.appendChild(description);
        } else {
            const info = document.createElement('div');
            const name = document.createElement('strong');
            setDetailText(name, entry.row['賽事'] || '—');
            info.appendChild(name);
            if (entry.row['賽事種類']) {
                const kind = document.createElement('span');
                kind.className = 'deck-detail-kind';
                setDetailText(kind, entry.row['賽事種類']);
                info.appendChild(kind);
            }
            const player = document.createElement('span');
            player.className = 'deck-detail-player';
            setDetailText(player, entry.row['選手(隊伍)'] || '—');
            info.appendChild(player);
            item.appendChild(info);

            const mixed = document.createElement('div');
            mixed.className = 'deck-detail-mixed';
            const mixedId = entry.row['混合牌組'];
            if (mixedId) {
                const mixedCard = allCards.find(function (candidate) { return candidate.id === mixedId; });
                if (mixedCard && mixedCard.src) {
                    const image = document.createElement('img');
                    image.src = mixedCard.src;
                    image.alt = decodeDisplayText('混合牌組 ' + mixedId);
                    image.title = decodeDisplayText('混合牌組 ' + mixedId);
                    image.className = colorMap[mixedCard.color] || '';
                    image.addEventListener('error', function () { setDetailText(mixed, mixedId); });
                    const trigger = document.createElement('button');
                    trigger.type = 'button';
                    trigger.className = 'deck-detail-mixed-trigger';
                    trigger.setAttribute('aria-label',
                        decodeDisplayText('查看混合牌組 ' + mixedCard.name + '（' + mixedId + '）'));
                    trigger.addEventListener('click', function () { switchDeckDetail(mixedCard); });
                    trigger.appendChild(image);
                    mixed.appendChild(trigger);
                } else {
                    setDetailText(mixed, mixedId);
                }
            }
            item.appendChild(mixed);
            const result = document.createElement('div');
            result.className = 'deck-detail-result';
            const score = document.createElement('strong');
            setDetailText(score, entry.row['歷史分數'] === '' ? '—' : entry.row['歷史分數'] + '分');
            const rank = document.createElement('span');
            rank.className = 'deck-detail-rank' + (entry.row['名次']
                ? (entry.row['名次'] === '\u51a0\u8ecd' ? ' is-champion' : ' is-placed')
                : '');
            setDetailText(rank, entry.row['名次'] || '參賽');
            result.append(score, rank);
            item.appendChild(result);
        }
        body.appendChild(item);
    });
    const loading = Object.keys(detailSources).some(function (key) {
        return !detailSources[key].rows;
    });
    setDetailText(document.getElementById('deck-detail-history-count'), '此區可上下捲動，共 ' + visible.length + ' 筆');
    scroll.hidden = visible.length === 0;
    empty.hidden = visible.length > 0 || loading;
    setDetailText(empty, entries.length ? '沒有符合篩選條件的紀錄。' : '暫無參賽或事件紀錄。');
    if (renderTrend) renderDetailStats(card);
}

function requestDetailSource(key) {
    const promise = loadDetailSource(key);
    if (activeDetailCard) renderDetailHistory(activeDetailCard);
    promise.then(function () {
        if (activeDetailCard) renderDetailHistory(activeDetailCard);
    }, function () {
        if (activeDetailCard) renderDetailHistory(activeDetailCard);
    });
}

function renderDetailVideos(card) {
    const container = document.getElementById('deck-detail-videos');
    const status = document.getElementById('deck-detail-videos-status');
    container.replaceChildren();
    const errors = [];
    let videos = [];
    if (card.videos) {
        try {
            videos = JSON.parse(card.videos);
            if (!Array.isArray(videos)) {
                errors.push('影片資訊必須是 JSON 陣列。');
                videos = [];
            }
        } catch (error) {
            if (!(error instanceof SyntaxError)) throw error;
            errors.push('影片資訊 JSON 格式無效。');
        }
    }
    let invalid = 0;
    videos.forEach(function (info) {
        const id = info && (info.url_id || info.url);
        if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
            invalid++;
            console.error('相關影片 ID 無效：', info);
            return;
        }
        if ((info.title != null && typeof info.title !== 'string') ||
            (info.date != null && typeof info.date !== 'string')) {
            errors.push('影片 ' + id + ' 的標題或日期格式無效。');
            return;
        }
        const link = document.createElement('a');
        link.href = 'https://www.youtube.com/watch?v=' + id;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.setAttribute('aria-label', decodeDisplayText('在 YouTube 開啟影片 ' + (info.title || id)));
        const img = document.createElement('img');
        img.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
        img.alt = decodeDisplayText('YouTube 影片縮圖');
        img.loading = 'lazy';
        const title = document.createElement('strong');
        setDetailText(title, info.title || '影片標題未提供');
        const date = document.createElement('time');
        if (info.date) {
            let key;
            try {
                key = String(detailDateKey(info.date));
            } catch (error) {
                errors.push('影片 ' + id + ' 的發布日期無效。');
            }
            if (key) {
                date.dateTime = key.slice(0, 4) + '-' + key.slice(4, 6) + '-' + key.slice(6, 8);
                setDetailText(date, info.date);
            } else {
                setDetailText(date, '發布日期無效');
            }
        } else {
            setDetailText(date, '發布日期未提供');
        }
        link.append(img, title, date);
        container.appendChild(link);
    });
    if (invalid) errors.unshift('有 ' + invalid + ' 筆影片 ID 無效，無法顯示。');
    const isEmpty = errors.length === 0 && videos.length === 0;
    status.classList.toggle('deck-detail-videos-status-empty', isEmpty);
    if (isEmpty) {
        const icon = createSvgElement('svg', {
            class: 'deck-detail-videos-empty-icon', viewBox: '0 0 24 24',
            'aria-hidden': 'true', focusable: 'false'
        });
        icon.append(
            createSvgElement('rect', { x: '3', y: '6', width: '12', height: '12', rx: '2' }),
            createSvgElement('path', { d: 'M15 10l5-3v10l-5-3' })
        );
        const message = document.createElement('span');
        setDetailText(message, '暫無相關影片。');
        status.replaceChildren(icon, message);
    } else {
        setDetailText(status, errors.length ? errors.join(' ') : '');
    }
}

function openDeckDetail(card) {
    const dialog = document.getElementById('deck-detail-dialog');
    activeDetailCard = card;
    detailHonorsSignature = null;
    for (let rank = 0; rank <= 10; rank++) dialog.classList.remove(getScoreColorClass(rank));
    const scoreColorClass = getScoreColorClass(card.score);
    if (scoreColorClass) dialog.classList.add(scoreColorClass);
    const colorClass = colorMap[card.color] || '';
    dialog.dataset.deckColor = colorClass;
    const image = document.getElementById('deck-detail-image');
    image.src = card.src;
    image.className = colorClass;
    setDetailText(document.getElementById('deck-detail-title'), card.name);
    setDetailText(document.getElementById('deck-detail-subtitle'), seriesNames.get(card.series) || card.series);
    const colorTag = document.getElementById('deck-detail-color-tag');
    colorTag.hidden = !colorClass;
    setDetailText(colorTag, colorClass ? card.color + '色牌組' : '');
    setDetailText(document.getElementById('deck-detail-score'), card.score);
    const article = document.getElementById('deck-detail-article');
    const articleUrl = card.href && safeHttpUrl(card.href);
    article.hidden = !card.href;
    setDetailText(article, articleUrl ? '查看構築文章 ↗' : '構築文章網址無效。');
    if (articleUrl) article.href = articleUrl;
    else {
        article.removeAttribute('href');
        if (card.href) console.error('構築文章網址無效：', card.href);
    }
    detailHistoryFilter = 'all';
    document.querySelectorAll('[data-detail-filter]').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.dataset.detailFilter === detailHistoryFilter));
    });
    renderDetailAppearance(card);
    renderDetailVideos(card);
    renderDetailHistory(card);
    if (!dialog.open) {
        lockDetailPageScroll();
        dialog.showModal();
    }
    renderDetailStats(card);
    requestDetailSource('details');
    requestDetailSource('events');
}

function switchDeckDetail(card) {
    const dialog = document.getElementById('deck-detail-dialog');
    if (!dialog.open) {
        openDeckDetail(card);
        return;
    }
    dialog.addEventListener('close', function () { openDeckDetail(card); }, { once: true });
    dialog.close();
}

function lockDetailPageScroll() {
    if (detailPageScrollPosition) return;
    detailPageScrollPosition = { x: window.scrollX, y: window.scrollY };
    document.body.style.setProperty('--deck-detail-scroll-top', -detailPageScrollPosition.y + 'px');
    document.body.style.setProperty('--deck-detail-scroll-left', -detailPageScrollPosition.x + 'px');
    document.documentElement.classList.add('deck-detail-open');
    window.scrollTo(0, 0);
}

function unlockDetailPageScroll() {
    const scrollPosition = detailPageScrollPosition;
    detailPageScrollPosition = null;
    document.documentElement.classList.remove('deck-detail-open');
    document.body.style.removeProperty('--deck-detail-scroll-top');
    document.body.style.removeProperty('--deck-detail-scroll-left');
    if (scrollPosition) window.scrollTo(scrollPosition.x, scrollPosition.y);
}

function setupDeckDetailDialog() {
    const dialog = document.getElementById('deck-detail-dialog');
    if (!dialog) return;
    let backdropPressed = false;
    function isBackdropEvent(event) {
        if (event.target !== dialog) return false;
        const rect = dialog.getBoundingClientRect();
        return event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom;
    }
    dialog.addEventListener('pointerdown', function (event) {
        backdropPressed = isBackdropEvent(event);
    });
    dialog.addEventListener('click', function (event) {
        if (backdropPressed && isBackdropEvent(event)) dialog.close();
        backdropPressed = false;
    });
    document.getElementById('deck-detail-close').addEventListener('click', function () { dialog.close(); });
    dialog.querySelector('.deck-detail-filters').addEventListener('click', function (event) {
        const button = event.target.closest('[data-detail-filter]');
        if (!button || button.disabled || !activeDetailCard) return;
        detailHistoryFilter = button.dataset.detailFilter;
        dialog.querySelectorAll('[data-detail-filter]').forEach(function (filter) {
            filter.setAttribute('aria-pressed', String(filter === button));
        });
        renderDetailHistory(activeDetailCard, false);
    });
    dialog.addEventListener('close', function () {
        if (!dialog.open) {
            activeDetailCard = null;
            clearTimeout(detailHonorsRefreshTimer);
            detailHonorsRefreshTimer = null;
            unlockDetailPageScroll();
        }
    });
    document.getElementById('tier-rows-container').addEventListener('click', function (event) {
        const trigger = event.target.closest('.deck-detail-trigger');
        if (!trigger) return;
        event.preventDefault();
        const mode = document.querySelector('input[name="selection-mode"]:checked');
        if (mode && mode.value === 'draw') return;
        const wrapper = trigger.closest('.deck-card-wrapper');
        const card = wrapper && allCards.find(function (item) { return item.id === wrapper.dataset.deckId; });
        if (card) openDeckDetail(card);
    });
}

// --- 動態產生分數表 HTML ---
function renderCards(cards) {
    const scores = [...new Set(cards.map(c => c.score))].sort((a, b) => b - a);
    const container = document.getElementById('tier-rows-container');
    let html = '';

    scores.forEach((score, scoreIndex) => {
        html += `<div class="tier-row ${getScoreColorClass(score)}" data-score="${score}">`;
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

            const inner = `<a href="#" class="deck-detail-trigger" aria-label="${escapeHtmlAttribute(card.id)} 牌組明細">${img}</a>`;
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
            qrText: qrText,
            dateLabel: '更新日期',
            date: latestScoreEffectiveDate || '無'
        });
        
        const posterUrl = 'https://cdn.jsdelivr.net/gh/winson082282/ua-tierlist-assets@main/BrandImage/MIZUONI-Poster-1200x630.webp';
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