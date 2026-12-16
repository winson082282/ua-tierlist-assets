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

// 顏色排序順序（分數段內排序用）
const colorOrder = {
    '黃': 0,
    '藍': 1,
    '紫': 2,
    '綠': 3,
    '紅': 4
};

let allCards = []; // 儲存所有牌組資料
let seriesNames = new Map();
let activeDetailCard = null;
const detailSources = {
    details: { label: '參賽明細', url: DECK_DETAILS_URL, columns: ['牌組ID', '日期', '賽事種類', '賽事', '選手(隊伍)', '歷史分數', '名次', '混合牌組'], rows: null, promise: null, error: null },
    events: { label: '事件', url: DECK_EVENTS_URL, columns: ['日期', '事件類型', '範圍', '代碼', '標題', '新分'], rows: null, promise: null, error: null }
};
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
    const rows = parseCSVObjects(csvText, ['分數', '分數差額', '系列ID', '顏色', '牌組ID', '初彈發售日', '最新彈發售日', '最新彈發售日(含點卡)', '超連結', '參賽次數', '冠軍次數', '上位次數', '出場率', '上位率', '相關影片']);
    const cards = [];

    for (const fields of rows) {

        //const imgurl = 'https://res.cloudinary.com/mizuoni/image/upload/';
        //const imgurl = 'https://i.postimg.cc/';
        const imgurl = 'https://cdn.jsdelivr.net/gh/winson082282/ua-tierlist-assets@main/DeckIcon/webp-150/';
        const score = parseInt(fields['分數'], 10);
        const diff = fields['分數差額'];
        const series = fields['系列ID'];
        const color = fields['顏色'];
        const iconName = fields['牌組ID'];
        const firstReleaseDate = fields['初彈發售日'];
        const latestReleaseDate = fields['最新彈發售日'];
        const latestReleaseDateWithPR = fields['最新彈發售日(含點卡)'];
        const href = fields['超連結'];
        //const src = iconName ? imgurl + PostimgID + '/' + iconName + '.jpg' : ''; //postimg的語法
        const src = iconName ? imgurl + iconName + '.webp' : '';

        if (!isNaN(score) && src) {
            cards.push({
                id: iconName,
                score,
                color,
                series,
                diff,
                src,
                href: href || null,
                statistics: [fields['參賽次數'], fields['冠軍次數'], fields['上位次數'], fields['出場率'], fields['上位率']],
                videos: fields['相關影片'],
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

function parseCSVObjects(text, requiredColumns) {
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
    const indexes = requiredColumns.map(function (column) {
        const index = headers.indexOf(column);
        if (index < 0 || headers.indexOf(column, index + 1) !== -1) {
            throw new Error('CSV 欄位缺少或重複：' + column);
        }
        return index;
    });
    return records.map(function (values, index) {
        if (values.length !== headers.length) throw new Error('CSV 第 ' + (index + 2) + ' 筆欄位數不符。');
        const result = {};
        requiredColumns.forEach(function (column, i) { result[column] = values[indexes[i]].trim(); });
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

function youtubeVideoId(value) {
    const safeUrl = safeHttpUrl(value);
    if (!safeUrl) return null;
    const url = new URL(safeUrl);
    let id = null;
    if (url.hostname === 'youtu.be') {
        id = url.pathname.slice(1);
    } else if (['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)) {
        if (url.pathname === '/watch') id = url.searchParams.get('v');
        else if (/^\/(?:shorts|embed)\//.test(url.pathname)) id = url.pathname.split('/')[2];
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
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

function renderDetailHistory(card) {
    const body = document.getElementById('deck-detail-history');
    const status = document.getElementById('deck-detail-source-status');
    const empty = document.getElementById('deck-detail-history-empty');
    body.replaceChildren();
    status.replaceChildren();
    const entries = [];

    Object.keys(detailSources).forEach(function (key) {
        const source = detailSources[key];
        if (!source.rows) {
            const line = document.createElement('p');
            line.textContent = source.error ? source.label + '載入失敗。' : '正在載入' + source.label + '…';
            if (source.error) {
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.textContent = '重試';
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

    entries.sort(function (a, b) {
        return b.row.dateKey - a.row.dateKey ||
            (a.type === b.type ? a.index - b.index : (a.type === 'events' ? -1 : 1));
    });
    entries.forEach(function (entry) {
        const tr = document.createElement('tr');
        if (entry.type === 'events') {
            tr.className = 'deck-detail-event';
            const td = document.createElement('td');
            td.colSpan = 6;
            td.textContent = entry.row['日期'] + '　' + entry.row['標題'] +
                (entry.row['新分'] !== '' ? '　新分 ' + entry.row['新分'] : '');
            tr.appendChild(td);
        } else {
            const values = [entry.row['日期'], entry.row['賽事'], entry.row['選手(隊伍)'],
                entry.row['歷史分數'], entry.row['名次'], entry.row['混合牌組']];
            values.forEach(function (value, index) {
                const td = document.createElement('td');
                td.textContent = value === '' ? '—' : value;
                if (index === 1 && entry.row['賽事種類']) {
                    const kind = document.createElement('span');
                    kind.className = 'deck-detail-kind';
                    kind.textContent = entry.row['賽事種類'];
                    td.appendChild(kind);
                }
                tr.appendChild(td);
            });
        }
        body.appendChild(tr);
    });
    empty.hidden = entries.length > 0 || Object.keys(detailSources).some(function (key) {
        return !detailSources[key].rows;
    });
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
    const urls = (card.videos || '').split(';').map(function (value) { return value.trim(); }).filter(Boolean);
    let invalid = 0;
    urls.forEach(function (value) {
        const id = youtubeVideoId(value);
        if (!id) {
            invalid++;
            console.error('相關影片網址無效：', value);
            return;
        }
        const link = document.createElement('a');
        link.href = safeHttpUrl(value);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.setAttribute('aria-label', '在 YouTube 開啟影片 ' + id);
        const img = document.createElement('img');
        img.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
        img.alt = 'YouTube 影片縮圖';
        img.loading = 'lazy';
        link.appendChild(img);
        container.appendChild(link);
    });
    status.textContent = invalid ? '有 ' + invalid + ' 筆影片網址無效，無法顯示。' :
        (urls.length ? '' : '暫無相關影片。');
}

function openDeckDetail(card) {
    const dialog = document.getElementById('deck-detail-dialog');
    activeDetailCard = card;
    document.getElementById('deck-detail-image').src = card.src;
    document.getElementById('deck-detail-title').textContent = card.id;
    document.getElementById('deck-detail-subtitle').textContent = (seriesNames.get(card.series) || card.series) + '・' + card.color;
    document.getElementById('deck-detail-score').textContent = card.score;
    const article = document.getElementById('deck-detail-article');
    const articleUrl = card.href && safeHttpUrl(card.href);
    article.hidden = !card.href;
    article.textContent = articleUrl ? '查看構築文章 ↗' : '構築文章網址無效。';
    if (articleUrl) article.href = articleUrl;
    else {
        article.removeAttribute('href');
        if (card.href) console.error('構築文章網址無效：', card.href);
    }
    const stats = document.getElementById('deck-detail-stats');
    stats.replaceChildren();
    ['參賽次數', '冠軍次數', '上位次數', '出場率', '上位率'].forEach(function (label, index) {
        const item = document.createElement('div');
        const value = document.createElement('strong');
        const caption = document.createElement('span');
        value.textContent = card.statistics && card.statistics[index] !== '' ? card.statistics[index] : '—';
        caption.textContent = label;
        item.append(value, caption);
        stats.appendChild(item);
    });
    renderDetailVideos(card);
    renderDetailHistory(card);
    if (!dialog.open) dialog.showModal();
    requestDetailSource('details');
    requestDetailSource('events');
}

function setupDeckDetailDialog() {
    const dialog = document.getElementById('deck-detail-dialog');
    if (!dialog) return;
    document.getElementById('deck-detail-close').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('close', function () {
        if (!dialog.open) activeDetailCard = null;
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
            qrText: qrText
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