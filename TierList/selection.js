(function () {
    'use strict';

    const SELECT_PARAM = 'select';
    const LEGACY_DECKS_PARAM = 'ua-decks';
    const RESULT_PARAM = 'ua-result';
    const VERSION_PARAM = 'ua-v';
    const URL_VERSION = '1';
    const URL_WARNING_LENGTH = 1800;
    const elements = {};
    const cardsById = new Map();
    const selectedIds = new Set();
    let selectionMode = 'view';
    let drawResult = [];

    function byId(id) {
        return document.getElementById(id);
    }

    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function setMessage(message, isError) {
        elements.status.textContent = message || '';
        elements.status.classList.toggle('is-error', !!isError);
    }

    function cardLabel(card) {
        return card.id;
    }

    function currentSelectedCards() {
        return Array.from(selectedIds)
            .map(function (id) { return cardsById.get(id); })
            .filter(Boolean);
    }

    function currentOutputCards() {
        return drawResult.length
            ? drawResult.reduce(function (cards, result) { return cards.concat(result); }, [])
            : currentSelectedCards();
    }

    function renderSelectedDecks() {
        updateCardSelectionState();
    }

    function updateCardSelectionState(root) {
        const scope = root || document;
        scope.querySelectorAll('.deck-card-wrapper[data-deck-id]').forEach(function (wrapper) {
            const id = wrapper.dataset.deckId;
            if (!cardsById.has(id)) return;

            const cardEl = wrapper.querySelector('.deck-card');
            if (!cardEl) return;

            const selected = selectedIds.has(id);
            cardEl.classList.toggle('is-selected', selected);
        });
        scope.querySelectorAll('.deck-card a').forEach(function (anchor) {
            if (selectionMode === 'draw') {
                anchor.setAttribute('tabindex', '-1');
                anchor.setAttribute('aria-disabled', 'true');
            } else {
                anchor.removeAttribute('tabindex');
                anchor.removeAttribute('aria-disabled');
            }
        });
    }

    function compressDeckIds(ids) {
        if (!window.LZString || typeof window.LZString.compressToEncodedURIComponent !== 'function') {
            throw new Error('網址壓縮元件尚未載入，請檢查網路連線後重新整理。');
        }
        return window.LZString.compressToEncodedURIComponent(ids.join('|'));
    }

    function decodeDeckIds(params) {
        if (params.has(SELECT_PARAM)) {
            if (!window.LZString || typeof window.LZString.decompressFromEncodedURIComponent !== 'function') {
                throw new Error('網址解壓縮元件尚未載入，請檢查網路連線後重新整理。');
            }
            if (params.has(VERSION_PARAM) && params.get(VERSION_PARAM) !== URL_VERSION) {
                throw new Error('分享網址版本不支援。');
            }
            const decoded = window.LZString.decompressFromEncodedURIComponent(params.get(SELECT_PARAM));
            if (!decoded) throw new Error('分享網址的 select 參數無法解壓縮。');
            const ids = decoded.split('|').map(function (id) { return id.trim(); }).filter(Boolean);
            if (!ids.length) throw new Error('分享網址沒有有效的牌組 ID。');
            return ids;
        }

        if (params.has(LEGACY_DECKS_PARAM)) {
            if (params.get(VERSION_PARAM) !== URL_VERSION) {
                throw new Error('舊版分享網址版本不支援。');
            }
            const ids = params.get(LEGACY_DECKS_PARAM).split(',').map(function (id) {
                return id.trim();
            }).filter(Boolean);
            if (!ids.length) throw new Error('分享網址沒有有效的牌組 ID。');
            return ids;
        }
        return null;
    }

    function makeShareUrl(ids, resultGroups) {
        const distinctIds = Array.from(new Set(ids));
        const url = new URL(window.location.href);
        url.searchParams.set(VERSION_PARAM, URL_VERSION);
        url.searchParams.set(SELECT_PARAM, compressDeckIds(distinctIds));
        url.searchParams.delete(LEGACY_DECKS_PARAM);
        if (resultGroups && resultGroups.length) {
            url.searchParams.set(RESULT_PARAM, resultGroups.map(function (group) {
                return group.map(function (card) { return card.id; }).join(',');
            }).join(';'));
        } else {
            url.searchParams.delete(RESULT_PARAM);
        }
        url.searchParams.delete('ua-count');
        url.searchParams.delete('ua-cap');
        url.searchParams.delete('ua-repeat');
        return url.toString();
    }

    async function shareSelectedDecks() {
        const cards = currentOutputCards();
        if (!cards.length) {
            setMessage('請先選取牌組或進行抽選，再複製分享網址。', true);
            return;
        }

        try {
            const url = makeShareUrl(cards.map(function (card) { return card.id; }), drawResult);
            await copyShareUrl(url);
            setMessage(url.length > URL_WARNING_LENGTH
                ? '分享網址已複製；網址較長，部分平台可能無法完整傳送。'
                : '分享網址已複製。', url.length > URL_WARNING_LENGTH);
        } catch (error) {
            setMessage(error.message, true);
        }
    }

    function parseDeckIdsFromUrl(value) {
        let url;
        try {
            url = new URL(value, window.location.href);
        } catch (error) {
            throw new Error('網址格式不正確。');
        }
        const ids = decodeDeckIds(url.searchParams);
        if (!ids) throw new Error('網址缺少牌組分享資料。');
        return ids;
    }

    function updateSourceCount(sourceNumber, uploadedFilePending) {
        const input = elements.sourceUrls[sourceNumber - 1];
        const countLabel = elements.sourceCounts[sourceNumber - 1];
        const value = input.value.trim();
        if (!value) {
            countLabel.textContent = uploadedFilePending ? '牌組數：無法統計' : '';
            countLabel.classList.toggle('is-error', !!uploadedFilePending);
            return;
        }

        try {
            const ids = parseDeckIdsFromUrl(value);
            countLabel.textContent = '牌組數：' + ids.length;
            countLabel.classList.remove('is-error');
        } catch (error) {
            countLabel.textContent = '牌組數：無法統計';
            countLabel.classList.add('is-error');
        }
    }

    function resolveDeckIds(ids) {
        const found = [];
        const missing = [];
        ids.forEach(function (id) {
            const card = cardsById.get(id);
            if (card) found.push(card);
            else missing.push(id);
        });
        return { cards: found, missing: missing };
    }

    function restoreFromCurrentUrl() {
        const params = new URL(window.location.href).searchParams;
        let deckIds;
        try {
            deckIds = decodeDeckIds(params);
        } catch (error) {
            setMessage(error.message, true);
            return;
        }

        if (!deckIds) {
            if (params.has(RESULT_PARAM)) {
                setMessage('分享網址缺少牌組資料，無法還原抽選結果。', true);
            }
            return;
        }

        const resolved = resolveDeckIds(deckIds);
        resolved.cards.forEach(function (card) { selectedIds.add(card.id); });

        const settingWarnings = [];
        const sharedResult = params.get(RESULT_PARAM);
        let missingResult = [];
        if (params.has(RESULT_PARAM)) {
            const resultGroups = String(sharedResult || '').split(';').map(function (group) {
                return group.split(',').map(function (id) { return id.trim(); }).filter(Boolean);
            }).filter(function (group) { return group.length > 0; });
            if (!resultGroups.length) settingWarnings.push('抽選結果參數沒有有效的牌組 ID');
            drawResult = resultGroups.map(function (group) {
                const result = resolveDeckIds(group);
                missingResult = missingResult.concat(result.missing);
                return result.cards;
            }).filter(function (group) { return group.length > 0; });
            elements.drawResult.hidden = drawResult.length === 0;
            renderDrawResult();
        }

        updateCustomInputs();
        renderSelectedDecks();

        const missingIds = resolved.missing.concat(missingResult);
        const warnings = [];
        if (missingIds.length) warnings.push('有牌組 ID 已不存在，未載入：' + Array.from(new Set(missingIds)).join(', '));
        if (settingWarnings.length) warnings.push(settingWarnings.join('、'));
        if (!warnings.length) {
            warnings.push('已從分享網址還原 '
                + (sharedResult ? drawResult.length + ' 組抽選結果' : resolved.cards.length + ' 副牌組') + '。');
        }
        setMessage(warnings.join('；'), missingIds.length > 0 || settingWarnings.length > 0);
    }

    function updateCustomInputs() {
        elements.drawCountCustom.hidden = selectedRadioValue('draw-count') !== 'custom';
        elements.scoreCapCustom.hidden = selectedRadioValue('score-cap') !== 'custom';
    }

    function selectedRadioValue(name) {
        const selected = document.querySelector('input[name="' + name + '"]:checked');
        return selected ? selected.value : '';
    }

    function updateSourceInputStates() {
        const disabled = [
            elements.useCurrentSelection.checked,
            elements.sameSource2.checked,
            elements.sameSource3.checked
        ];
        elements.sourceUrls.forEach(function (input, index) {
            input.disabled = disabled[index];
            byId('source-qr-file-' + (index + 1)).disabled = disabled[index];
        });
    }

    function getDrawSettings() {
        const count = Number(selectedRadioValue('draw-count') === 'custom'
            ? elements.drawCountCustom.value
            : selectedRadioValue('draw-count'));
        const cap = Number(selectedRadioValue('score-cap') === 'custom'
            ? elements.scoreCapCustom.value
            : selectedRadioValue('score-cap'));
        const repeat = Number(elements.drawRepeatCount.value);
        if (!Number.isInteger(count) || count < 1 || count > 20) {
            throw new Error('抽選數量必須是 1 到 20 的整數。');
        }
        if (!Number.isInteger(cap) || cap < 1 || cap > 100) {
            throw new Error('總分上限必須是 1 到 100 的正整數。');
        }
        if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10) {
            throw new Error('抽選次數必須是 1 到 10 的整數。');
        }
        return {
            count: count,
            cap: cap,
            repeat: repeat,
            allowDuplicates: elements.allowDuplicates.checked,
            exactScoreMatch: elements.exactScoreMatch.checked
        };
    }

    function readSourceIds(input, sourceNumber) {
        const value = input.value.trim();
        if (!value) return [];
        let ids;
        try {
            ids = parseDeckIdsFromUrl(value);
        } catch (error) {
            throw new Error('來源' + sourceNumber + '：' + error.message);
        }
        const resolved = resolveDeckIds(ids);
        if (resolved.missing.length) {
            throw new Error('來源' + sourceNumber + '包含不存在的牌組 ID：' + resolved.missing.join(', '));
        }
        return resolved.cards.map(function (card) { return card.id; });
    }

    function getDrawCandidates() {
        const baseIds = elements.useCurrentSelection.checked
            ? currentSelectedCards().map(function (card) { return card.id; })
            : readSourceIds(elements.sourceUrl1, 1);
        const ids = baseIds.slice();

        if (elements.sameSource2.checked) {
            ids.push.apply(ids, baseIds);
        } else {
            ids.push.apply(ids, readSourceIds(elements.sourceUrl2, 2));
        }
        if (elements.sameSource3.checked) {
            ids.push.apply(ids, baseIds);
        } else {
            ids.push.apply(ids, readSourceIds(elements.sourceUrl3, 3));
        }

        const uniqueIds = Array.from(new Set(ids));
        if (!uniqueIds.length) throw new Error('沒有可抽選的牌組，請先選牌或填入分享網址。');
        return uniqueIds.map(function (id) { return cardsById.get(id); }).filter(Boolean);
    }

    function shuffled(values) {
        const result = values.slice();
        for (let i = result.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const temp = result[i];
            result[i] = result[j];
            result[j] = temp;
        }
        return result;
    }

    function findRandomCombination(candidates, settings) {
        const eligible = shuffled(candidates.filter(function (card) {
            return Number.isInteger(card.score) && card.score >= 0 && card.score <= settings.cap;
        }));
        if (!eligible.length) return null;

        if (settings.allowDuplicates) {
            const memo = new Map();
            function canComplete(remaining, budget) {
                if (remaining === 0) return !settings.exactScoreMatch || budget === 0;
                if (budget < 0 || eligible.length === 0) return false;
                const key = remaining + ':' + budget;
                if (memo.has(key)) return memo.get(key);
                const possible = eligible.some(function (card) {
                    return card.score <= budget && canComplete(remaining - 1, budget - card.score);
                });
                memo.set(key, possible);
                return possible;
            }

            if (!canComplete(settings.count, settings.cap)) return null;
            const result = [];
            let remaining = settings.count;
            let budget = settings.cap;
            while (remaining > 0) {
                const possibleCards = eligible.filter(function (card) {
                    return card.score <= budget && canComplete(remaining - 1, budget - card.score);
                });
                const chosen = possibleCards[Math.floor(Math.random() * possibleCards.length)];
                result.push(chosen);
                budget -= chosen.score;
                remaining -= 1;
            }
            return result;
        }

        if (eligible.length < settings.count) return null;
        const memo = new Map();
        function canComplete(start, remaining, budget) {
            if (remaining === 0) return !settings.exactScoreMatch || budget === 0;
            if (eligible.length - start < remaining || budget < 0) return false;
            const key = start + ':' + remaining + ':' + budget;
            if (memo.has(key)) return memo.get(key);

            for (let index = start; index <= eligible.length - remaining; index++) {
                if (eligible[index].score <= budget && canComplete(index + 1, remaining - 1, budget - eligible[index].score)) {
                    memo.set(key, true);
                    return true;
                }
            }
            memo.set(key, false);
            return false;
        }

        if (!canComplete(0, settings.count, settings.cap)) return null;
        const result = [];
        let start = 0;
        let remaining = settings.count;
        let budget = settings.cap;
        while (remaining > 0) {
            const possibleIndexes = [];
            for (let index = start; index <= eligible.length - remaining; index++) {
                const card = eligible[index];
                if (card.score <= budget && canComplete(index + 1, remaining - 1, budget - card.score)) {
                    possibleIndexes.push(index);
                }
            }
            const chosenIndex = possibleIndexes[Math.floor(Math.random() * possibleIndexes.length)];
            const chosen = eligible[chosenIndex];
            result.push(chosen);
            start = chosenIndex + 1;
            budget -= chosen.score;
            remaining -= 1;
        }
        return result;
    }

    function drawDecks() {
        let candidates;
        let settings;
        try {
            settings = getDrawSettings();
            candidates = getDrawCandidates();
        } catch (error) {
            setMessage(error.message, true);
            return;
        }

        const results = [];
        for (let index = 0; index < settings.repeat; index++) {
            const result = findRandomCombination(candidates, settings);
            if (!result) {
                const withinCap = candidates.filter(function (card) { return card.score <= settings.cap; }).length;
                setMessage('第 ' + (index + 1) + ' 次抽選沒有符合條件的組合：候選牌組 ' + candidates.length + ' 副，其中 ' + withinCap
                    + ' 副不超過 ' + settings.cap + ' 分；請調整抽選數量、分數上限、重複規則或總分精準匹配設定。', true);
                elements.drawResult.hidden = true;
                drawResult = [];
                return;
            }
            results.push(result);
        }

        drawResult = results;
        elements.drawResult.hidden = false;
        renderDrawResult();
        setMessage('抽選完成，共產生 ' + results.length + ' 組結果。', false);
    }

    function renderDrawResult() {
        elements.resultDecks.innerHTML = drawResult.map(function (result, index) {
            const decks = result.map(function (card) {
                return '<article class="draw-result-item">'
                    + '<img src="' + escapeHtml(card.src) + '" alt="' + escapeHtml(cardLabel(card)) + '" crossorigin="anonymous">'
                    + '<span>' + escapeHtml(cardLabel(card)) + '</span>'
                    + '<strong>' + card.score + '分</strong></article>';
            }).join('');
            const total = result.reduce(function (sum, card) { return sum + card.score; }, 0);
            const totalMarkup = result.length > 1
                ? '<p>抽選總分：<strong>' + total + '</strong></p>'
                : '';
            const columns = Math.min(result.length, 3);
            const width = Math.max(160, 22 + columns * 100 + (columns - 1) * 8);
            return '<section class="draw-result-group" style="--result-columns:' + columns + ';--result-width:' + width + 'px" aria-labelledby="draw-result-title-' + (index + 1) + '">'
                + '<div class="draw-result-heading"><h4 id="draw-result-title-' + (index + 1) + '">抽選結果' + (index + 1) + '</h4>'
                + totalMarkup + '</div>'
                + '<div class="draw-result-group-decks">' + decks + '</div></section>';
        }).join('');
    }

    function clearDrawResult() {
        drawResult = [];
        elements.resultDecks.innerHTML = '';
        elements.drawResult.hidden = true;
        setMessage('已清除抽選結果。', false);
    }

    async function decodeQrImage(file) {
        if (!window.jsQR) throw new Error('QR 圖片解碼元件尚未載入，請檢查網路連線後重新整理。');
        let bitmap;
        let objectUrl;
        let image;
        const canvas = document.createElement('canvas');

        try {
            if ('createImageBitmap' in window) {
                bitmap = await window.createImageBitmap(file);
            } else {
                objectUrl = URL.createObjectURL(file);
                image = new Image();
                image.src = objectUrl;
                await new Promise(function (resolve, reject) {
                    image.onload = resolve;
                    image.onerror = function () { reject(new Error('無法讀取圖片檔。')); };
                });
            }

            const source = bitmap || image;
            canvas.width = source.width;
            canvas.height = source.height;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            context.drawImage(source, 0, 0);
            const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = window.jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: 'attemptBoth'
            });
            if (!decoded || !decoded.data) throw new Error('圖片中找不到可讀取的 QR Code。');
            parseDeckIdsFromUrl(decoded.data);
            return decoded.data;
        } finally {
            if (bitmap && typeof bitmap.close === 'function') bitmap.close();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        }
    }

    function attachSourceFileInput(input, urlInput, sourceNumber) {
        input.addEventListener('change', async function () {
            const file = input.files && input.files[0];
            if (!file) return;
            try {
                updateSourceCount(sourceNumber, true);
                setMessage('正在解析來源' + sourceNumber + ' QR 圖片...', false);
                const url = await decodeQrImage(file);
                const ids = parseDeckIdsFromUrl(url);
                const resolved = resolveDeckIds(ids);
                if (resolved.missing.length) {
                    throw new Error('QR Code 內含不存在的牌組 ID：' + resolved.missing.join(', '));
                }
                urlInput.value = url;
                updateSourceCount(sourceNumber);
                setMessage('來源' + sourceNumber + ' QR Code 讀取完成。', false);
            } catch (error) {
                updateSourceCount(sourceNumber, true);
                setMessage('來源' + sourceNumber + ' QR Code 讀取失敗：' + error.message, true);
            } finally {
                input.value = '';
            }
        });
    }

    async function copyShareUrl(value) {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(value);
            return;
        }

        const textarea = document.createElement('textarea');
        textarea.value = value;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        let copied;
        try {
            copied = document.execCommand('copy');
        } finally {
            document.body.removeChild(textarea);
        }
        if (!copied) throw new Error('複製失敗，請使用瀏覽器分享或複製網址功能。');
    }

    async function waitForOutputImage(image) {
        for (let attempt = 0; attempt < 50; attempt++) {
            if (image.naturalWidth > 0) return;
            if (typeof image.decode === 'function') {
                try {
                    await image.decode();
                } catch (error) {
                    // Some browsers reject decode() while a newly created image is still loading.
                }
                if (image.naturalWidth > 0) return;
            }
            await new Promise(function (resolve) { setTimeout(resolve, 100); });
        }
        throw new Error('有牌組圖片載入失敗，請稍後重試。');
    }

    async function exportSelectionImage() {
        const cards = currentSelectedCards();
        if (!cards.length) {
            setMessage('請先選取牌組，再匯出牌組圖片。', true);
            return;
        }

        const button = elements.exportButton;
        const originalText = button.textContent;
        const columns = Math.min(cards.length, 6);
        const exportNode = document.createElement('div');
        exportNode.style.position = 'fixed';
        exportNode.style.left = '-10000px';
        exportNode.style.top = '0';
        exportNode.style.display = 'grid';
        exportNode.style.gridTemplateColumns = 'repeat(' + columns + ', 120px)';
        exportNode.style.gap = '8px';
        exportNode.style.padding = '8px';
        exportNode.style.backgroundColor = '#ffffff';
        cards.forEach(function (card) {
            const image = document.createElement('img');
            image.alt = '';
            image.crossOrigin = 'anonymous';
            image.style.display = 'block';
            image.style.width = '120px';
            image.style.height = '120px';
            image.style.objectFit = 'contain';
            image.src = card.src;
            exportNode.appendChild(image);
        });

        button.disabled = true;
        button.textContent = '匯出中...';
        document.body.appendChild(exportNode);
        try {
            if (!window.html2canvas) throw new Error('圖片匯出元件尚未載入。');
            await Promise.all(Array.from(exportNode.querySelectorAll('img')).map(waitForOutputImage));
            const canvas = await window.html2canvas(exportNode, {
                useCORS: true,
                backgroundColor: '#ffffff',
                scale: 2
            });
            const link = document.createElement('a');
            link.download = 'ua-deck-selection-images.png';
            link.href = canvas.toDataURL('image/png');
            link.click();
            setMessage('已選牌組圖片已匯出。', false);
        } catch (error) {
            console.error('牌組結果圖片匯出失敗：', error);
            setMessage('圖片匯出失敗：' + error.message, true);
        } finally {
            document.body.removeChild(exportNode);
            button.disabled = false;
            button.textContent = originalText;
        }
    }

    function initializeCards(cards) {
        cardsById.clear();
        cards.forEach(function (card) {
            if (!card.id) throw new Error('牌組資料缺少穩定 ID，無法啟用選取功能。');
            if (cardsById.has(card.id)) throw new Error('牌組 ID 重複：' + card.id);
            cardsById.set(card.id, card);
        });
        restoreFromCurrentUrl();
        renderSelectedDecks();
        updateCardSelectionState();
        const params = new URL(window.location.href).searchParams;
        if (!params.has(SELECT_PARAM) && !params.has(LEGACY_DECKS_PARAM) && !params.has(RESULT_PARAM)) {
            setMessage('資料載入完成，共 ' + cardsById.size + ' 副牌組。', false);
        }
    }

    function cacheElements() {
        elements.container = document.querySelector('.tier-list-container');
        elements.panel = byId('selection-panel');
        elements.modeBar = byId('selection-mode-bar');
        elements.status = byId('selection-status');
        elements.drawCountCustom = byId('draw-count-custom');
        elements.scoreCapCustom = byId('score-cap-custom');
        elements.drawRepeatCount = byId('draw-repeat-count');
        elements.allowDuplicates = byId('allow-duplicate-decks');
        elements.exactScoreMatch = byId('exact-score-match');
        elements.sourceUrl1 = byId('source-url-1');
        elements.sourceUrl2 = byId('source-url-2');
        elements.sourceUrl3 = byId('source-url-3');
        elements.sourceUrls = [elements.sourceUrl1, elements.sourceUrl2, elements.sourceUrl3];
        elements.sourceCounts = [byId('source-count-1'), byId('source-count-2'), byId('source-count-3')];
        elements.useCurrentSelection = byId('source-current-selection');
        elements.sameSource2 = byId('source-same-2');
        elements.sameSource3 = byId('source-same-3');
        elements.drawResult = byId('draw-result');
        elements.resultDecks = byId('draw-result-decks');
        elements.exportButton = byId('export-selection-btn');
    }

    function applySelectionMode(mode) {
        selectionMode = mode === 'draw' ? 'draw' : 'view';
        elements.panel.hidden = selectionMode !== 'draw';
        if (elements.container) {
            elements.container.classList.toggle('selection-draw-mode', selectionMode === 'draw');
        }
        updateCardSelectionState();
    }

    function toggleDeckSelection(id) {
        if (!cardsById.has(id)) return;
        if (selectedIds.has(id)) selectedIds.delete(id);
        else selectedIds.add(id);
        drawResult = [];
        elements.drawResult.hidden = true;
        renderSelectedDecks();
        setMessage('目前選取 ' + selectedIds.size + ' 副牌組。', false);
    }

    function setTierSelection(button, selected) {
        const row = button.closest('.tier-row');
        if (!row) return;
        row.querySelectorAll('.deck-card-wrapper[data-deck-id]').forEach(function (wrapper) {
            if (row.style.display === 'none' || wrapper.style.display === 'none') return;
            const id = wrapper.dataset.deckId;
            if (!cardsById.has(id)) return;
            if (selected) selectedIds.add(id);
            else selectedIds.delete(id);
        });
        drawResult = [];
        elements.drawResult.hidden = true;
        renderSelectedDecks();
        setMessage('已' + (selected ? '全選' : '取消') + '此分數列；目前選取 ' + selectedIds.size + ' 副。', false);
    }

    function bindEvents() {
        document.addEventListener('click', function (event) {
            const selectAll = event.target.closest('.tier-select-all');
            const clearTier = event.target.closest('.tier-clear-selection');
            if (selectAll || clearTier) {
                if (selectionMode === 'draw') setTierSelection(selectAll || clearTier, !!selectAll);
                return;
            }

            if (selectionMode === 'draw') {
                const deckLink = event.target.closest('.deck-card a');
                if (deckLink) event.preventDefault();
                const cardImage = event.target.closest('.deck-card img');
                const wrapper = cardImage && cardImage.closest('.deck-card-wrapper[data-deck-id]');
                if (wrapper) {
                    if (deckLink) event.preventDefault();
                    toggleDeckSelection(wrapper.dataset.deckId);
                }
            }
        });

        byId('clear-selection-btn').addEventListener('click', function () {
            selectedIds.clear();
            drawResult = [];
            elements.drawResult.hidden = true;
            renderSelectedDecks();
            setMessage('已清除所有選取；目前選取 0 副牌組。', false);
        });
        byId('select-all-decks-btn').addEventListener('click', function () {
            cardsById.forEach(function (card) { selectedIds.add(card.id); });
            drawResult = [];
            elements.drawResult.hidden = true;
            renderSelectedDecks();
            setMessage('已全選所有牌組，共 ' + selectedIds.size + ' 副。', false);
        });
        byId('share-selection-btn').addEventListener('click', shareSelectedDecks);
        byId('draw-decks-btn').addEventListener('click', drawDecks);
        byId('clear-draw-result-btn').addEventListener('click', clearDrawResult);
        elements.exportButton.addEventListener('click', exportSelectionImage);

        elements.useCurrentSelection.addEventListener('change', updateSourceInputStates);
        elements.sameSource2.addEventListener('change', updateSourceInputStates);
        elements.sameSource3.addEventListener('change', updateSourceInputStates);
        elements.sourceUrls.forEach(function (input, index) {
            input.addEventListener('input', function () {
                updateSourceCount(index + 1);
            });
        });

        elements.modeBar.addEventListener('change', function (event) {
            if (event.target.name !== 'selection-mode') return;
            applySelectionMode(event.target.value);
            setMessage(selectionMode === 'draw' ? '抽選模式：可選取牌組或使用分數列操作。' : '觀看模式：牌組連結可正常開啟。', false);
        });

        document.querySelectorAll('input[name="draw-count"], input[name="score-cap"]').forEach(function (radio) {
            radio.addEventListener('change', updateCustomInputs);
        });
        attachSourceFileInput(byId('source-qr-file-1'), elements.sourceUrl1, 1);
        attachSourceFileInput(byId('source-qr-file-2'), elements.sourceUrl2, 2);
        attachSourceFileInput(byId('source-qr-file-3'), elements.sourceUrl3, 3);
        updateSourceInputStates();
        applySelectionMode('view');
    }

    function bootstrap() {
        cacheElements();
        bindEvents();
        updateCustomInputs();
        window.addEventListener('tierlist:ready', function (event) {
            try {
                initializeCards(event.detail.cards);
            } catch (error) {
                setMessage('選牌功能初始化失敗：' + error.message, true);
                console.error('選牌功能初始化失敗：', error);
            }
        });
        window.addEventListener('tierlist:rendered', function (event) {
            updateCardSelectionState(event.detail && event.detail.container);
        });
        window.addEventListener('tierlist:error', function () {
            setMessage('天梯資料載入失敗，選牌與抽選功能無法使用。', true);
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
    } else {
        bootstrap();
    }
})();
