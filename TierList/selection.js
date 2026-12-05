(function () {
    'use strict';

    const SELECT_PARAM = 'select';
    const URL_WARNING_LENGTH = 1800;
    const sourceLabels = ['我的牌組', '好友牌組1', '好友牌組2'];
    const elements = {};
    const cardsById = new Map();
    const selectedIds = new Set();
    let cardsReady = false;
    let selectionCodec = null;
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
        elements.status.textContent = decodeDisplayText(message);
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

    function renderSelectedDecks() {
        updateCardSelectionState();
        const cards = currentSelectedCards();
        elements.sourceCount1.textContent = decodeDisplayText('牌組數：' + cards.length + '副。');
        renderSourceBreakdown(1, cards, 0);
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
        if (!selectionCodec) throw new Error('系列索引資料尚未載入。');
        return selectionCodec.encode(ids);
    }

    function decodeDeckIds(params) {
        if (params.has(SELECT_PARAM)) {
            if (!selectionCodec) throw new Error('系列索引資料尚未載入。');
            return selectionCodec.decode(params.get(SELECT_PARAM));
        }
        return null;
    }

    function makeShareUrl(ids) {
        const distinctIds = Array.from(new Set(ids));
        const url = new URL(window.location.href);
        url.searchParams.set(SELECT_PARAM, compressDeckIds(distinctIds));
        url.searchParams.delete('ua-v');
        url.searchParams.delete('ua-result');
        url.searchParams.delete('ua-decks');
        url.searchParams.delete('ua-count');
        url.searchParams.delete('ua-cap');
        url.searchParams.delete('ua-repeat');
        return url.toString();
    }

    async function shareSelectedDecks() {
        const cards = currentSelectedCards();
        if (!cards.length) {
            setMessage('請先選取牌組，再複製分享網址。', true);
            return;
        }

        try {
            const url = makeShareUrl(cards.map(function (card) { return card.id; }));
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

    function renderSourceBreakdown(sourceNumber, cards, missingCount) {
        const colorLabels = ['黃', '藍', '紫', '綠', '紅'];
        const scores = Array.from({ length: 11 }, function (_, index) { return 10 - index; });
        const counts = new Map(scores.map(function (score) {
            return [score, new Map(colorLabels.map(function (color) { return [color, 0]; }))];
        }));
        let unknownColors = 0;
        let unknownScores = 0;

        cards.forEach(function (card) {
            const validColor = colorLabels.includes(card.color);
            const scoreCounts = counts.get(card.score);
            if (!validColor) unknownColors++;
            if (!scoreCounts) unknownScores++;
            if (validColor && scoreCounts) scoreCounts.set(card.color, scoreCounts.get(card.color) + 1);
        });

        const table = elements['sourceBreakdown' + sourceNumber];
        const body = table.tBodies[0];
        const rows = document.createDocumentFragment();
        const colorTotals = new Map(colorLabels.map(function (color) { return [color, 0]; }));
        let rowCount = 0;
        scores.forEach(function (score) {
            const scoreCounts = counts.get(score);
            if (!colorLabels.some(function (color) { return scoreCounts.get(color) > 0; })) return;

            const row = document.createElement('tr');
            const heading = document.createElement('th');
            heading.scope = 'row';
            heading.textContent = score + '分';
            row.appendChild(heading);
            let scoreTotal = 0;
            colorLabels.forEach(function (color) {
                const cell = document.createElement('td');
                const count = scoreCounts.get(color);
                cell.textContent = count ? String(count) : '';
                row.appendChild(cell);
                scoreTotal += count;
                colorTotals.set(color, colorTotals.get(color) + count);
            });
            const totalCell = document.createElement('td');
            totalCell.textContent = String(scoreTotal);
            row.appendChild(totalCell);
            rows.appendChild(row);
            rowCount++;
        });
        if (rowCount > 0) {
            const totalRow = document.createElement('tr');
            totalRow.className = 'source-breakdown-total-row';
            const totalHeading = document.createElement('th');
            totalHeading.scope = 'row';
            totalHeading.textContent = '加總';
            totalRow.appendChild(totalHeading);
            let grandTotal = 0;
            colorLabels.forEach(function (color) {
                const cell = document.createElement('td');
                const count = colorTotals.get(color);
                cell.textContent = count ? String(count) : '';
                totalRow.appendChild(cell);
                grandTotal += count;
            });
            const grandTotalCell = document.createElement('td');
            grandTotalCell.textContent = String(grandTotal);
            totalRow.appendChild(grandTotalCell);
            rows.appendChild(totalRow);
        }
        body.replaceChildren(rows);
        table.hidden = rowCount === 0;
        const warnings = [];
        if (missingCount) warnings.push('未辨識 ' + missingCount + ' 副牌組，未列入顏色與分數統計。');
        if (unknownColors) warnings.push(unknownColors + ' 副牌組的顏色無法統計。');
        if (unknownScores) warnings.push(unknownScores + ' 副牌組的分數不在 0–10 分範圍內。');
        elements['sourceStatisticsWarning' + sourceNumber].textContent = decodeDisplayText(warnings.join(' '));
    }

    function updateSourceCount(sourceNumber, uploadedFilePending) {
        const input = elements['sourceUrl' + sourceNumber];
        const countLabel = elements['sourceCount' + sourceNumber];
        const value = input.value.trim();
        if (!value) {
            countLabel.textContent = decodeDisplayText(uploadedFilePending ? '牌組數：無法統計' : '');
            countLabel.classList.toggle('is-error', !!uploadedFilePending);
            renderSourceBreakdown(sourceNumber, [], 0);
            return;
        }

        let ids;
        try {
            ids = parseDeckIdsFromUrl(value);
        } catch (error) {
            countLabel.textContent = decodeDisplayText('牌組數：無法統計');
            countLabel.classList.add('is-error');
            renderSourceBreakdown(sourceNumber, [], 0);
            return;
        }

        countLabel.textContent = decodeDisplayText('牌組數：' + ids.length + '副。');
        countLabel.classList.remove('is-error');
        if (!cardsReady) {
            renderSourceBreakdown(sourceNumber, [], 0);
            elements['sourceStatisticsWarning' + sourceNumber].textContent = decodeDisplayText('牌組資料尚未載入，暫無法統計顏色與分數。');
            return;
        }
        const resolved = resolveDeckIds(ids);
        renderSourceBreakdown(sourceNumber, resolved.cards, resolved.missing.length);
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

        if (!deckIds) return;

        applySelectionMode('draw');
        const resolved = resolveDeckIds(deckIds);
        resolved.cards.forEach(function (card) { selectedIds.add(card.id); });

        renderSelectedDecks();
        const missingMessage = resolved.missing.length
            ? '有 ' + resolved.missing.length + ' 副牌組不存在：' + resolved.missing.join('、') + '。'
            : '';
        setMessage('已從分享網址還原 ' + resolved.cards.length + ' 副牌組。' + missingMessage, !!resolved.missing.length);
    }

    function updateSourceInputStates() {
        [
            {
                enabled: elements.sourceEnabled2.checked,
                section: elements.source2Inputs,
                controls: [
                    elements.sourceUrl2,
                    elements.sourceQrButton2,
                    elements.sourceQrFile2,
                    elements.sourceDrawCount2,
                    elements.source2CountIncrement,
                    elements.source2CountDecrement
                ]
            },
            {
                enabled: elements.sourceEnabled3.checked,
                section: elements.source3Inputs,
                controls: [
                    elements.sourceUrl3,
                    elements.sourceQrButton3,
                    elements.sourceQrFile3,
                    elements.sourceDrawCount3,
                    elements.source3CountIncrement,
                    elements.source3CountDecrement
                ]
            }
        ].forEach(function (source) {
            source.controls.forEach(function (control) {
                control.disabled = !source.enabled;
            });
            source.section.hidden = !source.enabled;
        });
        if (drawResult.length) renderDrawResult();
    }

    function clampNumericInput(input) {
        const min = Number(input.min);
        const max = Number(input.max);
        const value = input.value.trim() ? input.valueAsNumber : min;
        const clamped = Number.isFinite(value)
            ? Math.min(max, Math.max(min, Math.round(value)))
            : min;
        input.value = String(clamped);
        return clamped;
    }

    function bindNumberStepper(input, incrementButton, decrementButton) {
        incrementButton.addEventListener('click', function () {
            input.stepUp();
        });
        decrementButton.addEventListener('click', function () {
            input.stepDown();
        });
    }

    function getDrawSettings() {
        const count = clampNumericInput(elements.drawCount);
        const cap = clampNumericInput(elements.scoreCap);
        const repeat = clampNumericInput(elements.drawRepeatCount);
        const quotas = [
            count,
            elements.sourceEnabled2.checked ? clampNumericInput(elements.sourceDrawCount2) : 0,
            elements.sourceEnabled3.checked ? clampNumericInput(elements.sourceDrawCount3) : 0
        ];
        return {
            quotas: quotas,
            totalCount: quotas.reduce(function (sum, quota) { return sum + quota; }, 0),
            cap: cap,
            repeat: repeat,
            uniqueColors: elements.uniqueColors.checked,
            uniqueSeries: elements.uniqueSeries.checked,
            uniqueSeriesColors: elements.uniqueSeriesColors.checked,
            exactScoreMatch: elements.exactScoreMatch.checked
        };
    }

    function readSourceIds(input, sourceNumber) {
        const value = input.value.trim();
        if (!value) throw new Error(sourceLabels[sourceNumber - 1] + '已加入，請填入分享網址。');
        let ids;
        try {
            ids = parseDeckIdsFromUrl(value);
        } catch (error) {
            throw new Error(sourceLabels[sourceNumber - 1] + '：' + error.message);
        }
        const resolved = resolveDeckIds(ids);
        if (resolved.missing.length) {
            throw new Error(sourceLabels[sourceNumber - 1] + '包含不存在的牌組 ID：' + resolved.missing.join(', '));
        }
        return resolved.cards.map(function (card) { return card.id; });
    }

    function getDrawCandidates() {
        const sourcePools = [
            {
                number: 1,
                ids: currentSelectedCards().map(function (card) { return card.id; })
            }
        ];
        if (elements.sourceEnabled2.checked) {
            sourcePools.push({ number: 2, ids: readSourceIds(elements.sourceUrl2, 2) });
        }
        if (elements.sourceEnabled3.checked) {
            sourcePools.push({ number: 3, ids: readSourceIds(elements.sourceUrl3, 3) });
        }

        if (!sourcePools[0].ids.length) {
            throw new Error('請先選取至少一副牌組。');
        }

        const candidatesById = new Map();
        sourcePools.forEach(function (source) {
            source.ids.forEach(function (id) {
                if (!candidatesById.has(id)) {
                    const match = /^([^-|]{3})-([RBGYP])[0-9]{2}$/.exec(id);
                    if (!match) throw new Error('牌組 ID 格式不正確：' + id);
                    candidatesById.set(id, {
                        card: cardsById.get(id),
                        series: match[1],
                        color: match[2],
                        seriesColor: match[1] + '-' + match[2],
                        sourceIndexes: []
                    });
                }
                const candidate = candidatesById.get(id);
                const sourceIndex = source.number - 1;
                if (!candidate.sourceIndexes.includes(sourceIndex)) {
                    candidate.sourceIndexes.push(sourceIndex);
                }
            });
        });

        return Array.from(candidatesById.values());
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
        const scoreCapEnabled = settings.totalCount > 1;
        const exactScoreMatch = scoreCapEnabled && settings.exactScoreMatch;
        const budgetLimit = scoreCapEnabled ? settings.cap : Infinity;
        const eligible = shuffled(candidates.filter(function (candidate) {
            return Number.isInteger(candidate.card.score)
                && candidate.card.score >= 0
                && (!scoreCapEnabled || candidate.card.score <= settings.cap);
        }));
        if (!eligible.length) return null;

        function remainingCount(quotas) {
            return quotas.reduce(function (sum, quota) { return sum + quota; }, 0);
        }

        function reduceQuota(quotas, sourceIndex) {
            const result = quotas.slice();
            result[sourceIndex] -= 1;
            return result;
        }

        const memo = new Map();
        const colors = new Set();
        const series = new Set();
        const seriesColors = new Set();
        // Either broader restriction already prevents a repeated series/color pair.
        const checkSeriesColors = settings.uniqueSeriesColors && !settings.uniqueColors && !settings.uniqueSeries;

        function conflicts(candidate) {
            return (settings.uniqueColors && colors.has(candidate.color))
                || (settings.uniqueSeries && series.has(candidate.series))
                || (checkSeriesColors && seriesColors.has(candidate.seriesColor));
        }

        function addCandidate(candidate) {
            if (settings.uniqueColors) colors.add(candidate.color);
            if (settings.uniqueSeries) series.add(candidate.series);
            if (checkSeriesColors) seriesColors.add(candidate.seriesColor);
        }

        function removeCandidate(candidate) {
            if (settings.uniqueColors) colors.delete(candidate.color);
            if (settings.uniqueSeries) series.delete(candidate.series);
            if (checkSeriesColors) seriesColors.delete(candidate.seriesColor);
        }

        function hasEnoughCandidates(start, remaining, budget) {
            const counts = [0, 0, 0, 0];
            const availableColors = [new Set(), new Set(), new Set(), new Set()];
            const availableSeries = [new Set(), new Set(), new Set(), new Set()];
            const availablePairs = [new Set(), new Set(), new Set(), new Set()];
            const scores = [];

            for (let index = start; index < eligible.length; index++) {
                const candidate = eligible[index];
                if (candidate.card.score > budget || conflicts(candidate)) continue;
                const sources = candidate.sourceIndexes.filter(function (sourceIndex) {
                    return remaining[sourceIndex] > 0;
                });
                if (!sources.length) continue;
                scores.push(candidate.card.score);
                sources.push(3);
                sources.forEach(function (sourceIndex) {
                    counts[sourceIndex]++;
                    if (settings.uniqueColors) availableColors[sourceIndex].add(candidate.color);
                    if (settings.uniqueSeries) availableSeries[sourceIndex].add(candidate.series);
                    if (checkSeriesColors) availablePairs[sourceIndex].add(candidate.seriesColor);
                });
            }

            const needed = remaining.concat(remainingCount(remaining));
            for (let index = 0; index < needed.length; index++) {
                if (counts[index] < needed[index]
                    || (settings.uniqueColors && availableColors[index].size < needed[index])
                    || (settings.uniqueSeries && availableSeries[index].size < needed[index])
                    || (checkSeriesColors && availablePairs[index].size < needed[index])) return false;
            }

            scores.sort(function (a, b) { return a - b; });
            const count = needed[3];
            const minimum = scores.slice(0, count).reduce(function (sum, score) { return sum + score; }, 0);
            if (minimum > budget) return false;
            const maximum = scores.slice(-count).reduce(function (sum, score) { return sum + score; }, 0);
            if (!exactScoreMatch) return true;
            if (maximum < budget) return false;

            // Every sum of count scores differs from count * base by a multiple of this GCD.
            const base = scores[0];
            const divisor = scores.reduce(function (gcd, score) {
                let difference = score - base;
                while (difference) {
                    const remainder = gcd % difference;
                    gcd = difference;
                    difference = remainder;
                }
                return gcd;
            }, 0);
            return divisor ? (budget - count * base) % divisor === 0 : budget === count * base;
        }

        function canComplete(start, remaining, budget) {
            if (remainingCount(remaining) === 0) return !exactScoreMatch || budget === 0;
            if (eligible.length - start < remainingCount(remaining) || budget < 0) return false;
            if (settings.uniqueColors && remainingCount(remaining) > 5 - colors.size) return false;
            const key = JSON.stringify([
                start, remaining, budget,
                Array.from(colors).sort(), Array.from(series).sort(), Array.from(seriesColors).sort()
            ]);
            if (memo.has(key)) return memo.get(key);
            if (!hasEnoughCandidates(start, remaining, budget)) {
                memo.set(key, false);
                return false;
            }

            const candidate = eligible[start];
            if (canComplete(start + 1, remaining, budget)) {
                memo.set(key, true);
                return true;
            }
            if (candidate.card.score <= budget && !conflicts(candidate)) {
                addCandidate(candidate);
                for (const sourceIndex of candidate.sourceIndexes) {
                    if (remaining[sourceIndex] > 0
                        && canComplete(start + 1, reduceQuota(remaining, sourceIndex), budget - candidate.card.score)) {
                        removeCandidate(candidate);
                        memo.set(key, true);
                        return true;
                    }
                }
                removeCandidate(candidate);
            }
            memo.set(key, false);
            return false;
        }

        if (!canComplete(0, settings.quotas, budgetLimit)) return null;
        const result = [];
        let start = 0;
        let remaining = settings.quotas.slice();
        let budget = budgetLimit;
        while (remainingCount(remaining) > 0) {
            const possibleChoices = [];
            if (canComplete(start + 1, remaining, budget)) {
                possibleChoices.push({ skip: true });
            }
            const candidate = eligible[start];
            if (candidate.card.score <= budget && !conflicts(candidate)) {
                addCandidate(candidate);
                candidate.sourceIndexes.forEach(function (sourceIndex) {
                    if (remaining[sourceIndex] <= 0) return;
                    const nextRemaining = reduceQuota(remaining, sourceIndex);
                    if (canComplete(start + 1, nextRemaining, budget - candidate.card.score)) {
                        possibleChoices.push({
                            candidate: candidate,
                            sourceIndex: sourceIndex,
                            remaining: nextRemaining
                        });
                    }
                });
                removeCandidate(candidate);
            }
            if (!possibleChoices.length) return null;
            const chosen = possibleChoices[Math.floor(Math.random() * possibleChoices.length)];
            if (chosen.skip) {
                start += 1;
                continue;
            }
            result.push({ card: chosen.candidate.card, sourceIndex: chosen.sourceIndex });
            addCandidate(chosen.candidate);
            remaining = chosen.remaining;
            start += 1;
            budget -= chosen.candidate.card.score;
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
            drawResult = [];
            elements.drawResult.hidden = true;
            setMessage(error.message, true);
            return;
        }

        const results = [];
        for (let index = 0; index < settings.repeat; index++) {
            if (candidates.length < settings.totalCount) {
                setMessage('候選牌組數量'+'(' + candidates.length + ')'+'必須大於或等於每組抽選數量(' + settings.totalCount + ')。', true);
                return;
            }
            const result = findRandomCombination(candidates, settings);
            if (!result) {
                const sourceCounts = settings.quotas.map(function (quota, sourceIndex) {
                    return quota ? sourceLabels[sourceIndex] + '：' + quota + ' 副' : '';
                }).filter(Boolean);
                const sourceDetails = sourceCounts.length > 1 ? '（' + sourceCounts.join('、') + '）' : '';
                setMessage('沒有符合條件的組合。候選牌組共 ' + candidates.length + ' 副(不重複)；'
                    + '抽選數量：' + settings.totalCount + ' 副' + sourceDetails + '；'
                    + '請調整設定「牌組數量」、「總分上限」、「顏色與系列不重複限制」或「必定符合總分上限」。', true);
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
        const showSources = elements.sourceEnabled2.checked || elements.sourceEnabled3.checked;
        elements.resultDecks.innerHTML = drawResult.map(function (result, index) {
            const orderedResult = result.slice().sort(function (a, b) {
                return a.sourceIndex - b.sourceIndex
                    || b.card.score - a.card.score
                    || (colorOrder[a.card.color] ?? 999) - (colorOrder[b.card.color] ?? 999);
            });
            const decks = orderedResult.map(function (entry) {
                const card = entry.card;
                const source = sourceLabels[entry.sourceIndex];
                return '<article class="draw-result-item">'
                    + '<img src="' + escapeHtml(card.src) + '" alt="' + escapeHtml(cardLabel(card)) + '" crossorigin="anonymous">'
                    + '<span>' + escapeHtml(cardLabel(card)) + '</span>'
                    + (showSources ? '<small class="draw-result-sources">' + escapeHtml(source) + '</small>' : '')
                    + '<strong>' + card.score + '分</strong></article>';
            }).join('');
            const total = result.reduce(function (sum, entry) { return sum + entry.card.score; }, 0);
            const totalMarkup = result.length > 1
                ? '<p>該組總分：<strong>' + total + '</strong></p>'
                : '';
            const columns = Math.min(result.length, 3);
            const width = Math.max(160, 22 + columns * 100 + (columns - 1) * 8);
            return '<section class="draw-result-group" style="--result-columns:' + columns + ';--result-width:' + width + 'px" aria-labelledby="draw-result-title-' + (index + 1) + '">'
                + '<div class="draw-result-heading"><h4 id="draw-result-title-' + (index + 1) + '">第' + (index + 1) + '組</h4>'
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
            function scan(width, height) {
                canvas.width = width;
                canvas.height = height;
                const context = canvas.getContext('2d', { willReadFrequently: true });
                context.drawImage(source, 0, 0);
                const imageData = context.getImageData(0, 0, width, height);
                return window.jsQR(imageData.data, width, height, {
                    inversionAttempts: 'attemptBoth'
                });
            }

            const width = Math.min(source.width, 512);
            const height = Math.min(source.height, 512);
            let decoded = scan(width, height);
            if ((!decoded || !decoded.data) && (width !== source.width || height !== source.height)) {
                decoded = scan(source.width, source.height);
            }
            if (!decoded || !decoded.data) throw new Error('圖片中找不到可讀取的 QR Code。');
            parseDeckIdsFromUrl(decoded.data);
            return decoded.data;
        } finally {
            if (bitmap && typeof bitmap.close === 'function') bitmap.close();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        }
    }

    function attachSourceFileInput(button, input, urlInput, sourceNumber) {
        button.addEventListener('click', function () { input.click(); });
        input.addEventListener('change', async function () {
            const file = input.files && input.files[0];
            if (!file) return;
            try {
                updateSourceCount(sourceNumber, true);
                setMessage('正在解析' + sourceLabels[sourceNumber - 1] + '的 QR 圖片...', false);
                const url = await decodeQrImage(file);
                const ids = parseDeckIdsFromUrl(url);
                const resolved = resolveDeckIds(ids);
                if (resolved.missing.length) {
                    throw new Error('QR Code 內含不存在的牌組 ID：' + resolved.missing.join(', '));
                }
                urlInput.value = url;
                updateSourceCount(sourceNumber);
                setMessage(sourceLabels[sourceNumber - 1] + ' QR Code 讀取完成。', false);
            } catch (error) {
                updateSourceCount(sourceNumber, true);
                setMessage(sourceLabels[sourceNumber - 1] + ' QR Code 讀取失敗：' + error.message, true);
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

    let lastExportTitle = '我的牌組';

    // 去除 Windows/macOS 檔名不允許的字元；清空後回退為預設標題。
    function sanitizeFilenameTitle(title) {
        const cleaned = String(title == null ? '' : title)
            .replace(/[\\/:*?"<>|]/g, '')
            .trim();
        return cleaned || '我的牌組';
    }

    // 跳出標題輸入 dialog，確認後回傳 { title, hideHeader }（hideHeader 代表匯出時不含標題列與 QR Code），取消則回傳 null。
    function promptExportTitle() {
        const dialog = elements.exportTitleDialog;
        const input = elements.exportTitleInput;
        if (!dialog || typeof dialog.showModal !== 'function') {
            const typed = window.prompt('請輸入匯出圖片標題：', lastExportTitle);
            if (typed == null) return Promise.resolve(null);
            lastExportTitle = typed.trim() || '我的牌組';
            return Promise.resolve({ title: lastExportTitle, hideHeader: false });
        }

        return new Promise(function (resolve) {
            input.value = lastExportTitle;
            dialog.returnValue = '';

            function onClose() {
                dialog.removeEventListener('close', onClose);
                if (dialog.returnValue === 'confirm' || dialog.returnValue === 'confirm-no-header') {
                    lastExportTitle = input.value.trim() || '我的牌組';
                    resolve({ title: lastExportTitle, hideHeader: dialog.returnValue === 'confirm-no-header' });
                } else {
                    resolve(null);
                }
            }

            dialog.addEventListener('close', onClose);
            dialog.showModal();
            input.focus();
            input.select();
        });
    }

    async function exportSelectionImage() {
        const cards = currentSelectedCards();
        if (!cards.length) {
            setMessage('請先選取牌組，再匯出牌組圖片。', true);
            return;
        }

        const promptResult = await promptExportTitle();
        if (promptResult === null) return;
        const title = promptResult.title;
        const hideHeader = promptResult.hideHeader;

        const button = elements.exportButton;
        const originalText = button.textContent;
        const target = document.querySelector('.tier-list-surface');
        if (!target) {
            setMessage('找不到分數表，無法匯出牌組圖片。', true);
            return;
        }

        const selectedIdsForExport = new Set(cards.map(function (card) { return card.id; }));
        const exportNode = target.cloneNode(true);
        exportNode.classList.add('selection-draw-mode');
        exportNode.querySelectorAll('[id]').forEach(function (element) {
            element.removeAttribute('id');
        });
        exportNode.style.position = 'fixed';
        exportNode.style.left = '-10000px';
        exportNode.style.top = '0';
        exportNode.style.width = target.getBoundingClientRect().width + 'px';
        exportNode.style.backgroundColor = '#faf6f0';
        exportNode.querySelectorAll('.tier-row').forEach(function (row) {
            let selectedCount = 0;
            row.querySelectorAll('.deck-card-wrapper[data-deck-id]').forEach(function (wrapper) {
                if (!selectedIdsForExport.has(wrapper.dataset.deckId)) {
                    wrapper.remove();
                    return;
                }

                wrapper.style.display = '';
                selectedCount += 1;
            });

            if (selectedCount === 0) {
                row.remove();
            } else {
                row.style.display = '';
            }
        });
        exportNode.querySelectorAll('img[data-src]').forEach(function (image) {
            image.removeAttribute('loading');
            image.src = image.dataset.src;
        });

        button.disabled = true;
        button.textContent = '匯出中...';
        document.body.appendChild(exportNode);
        try {
            if (!window.TierListImageExport || typeof window.TierListImageExport.exportElementToJpg !== 'function') {
                throw new Error('圖片匯出元件尚未載入。');
            }
            if (!hideHeader) {
                const shareUrl = makeShareUrl(cards.map(function (card) { return card.id; }));
                const header = window.TierListImageExport.buildExportHeader({ title: title, qrText: shareUrl });
                exportNode.insertBefore(header, exportNode.firstChild);
            }

            await window.TierListImageExport.waitForImagesReady(exportNode);
            const filename = sanitizeFilenameTitle(title) + '_' + window.TierListImageExport.buildTimestampSuffix() + '.jpg';
            await window.TierListImageExport.exportElementToJpg(exportNode, {
                filename: filename,
                backgroundColor: '#faf6f0'
            });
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

    function initializeCards(cards, seriesIndexes) {
        cardsReady = false;
        cardsById.clear();
        if (!window.SelectionCodec) throw new Error('網址編碼元件尚未載入，請重新整理頁面。');
        selectionCodec = window.SelectionCodec.create(seriesIndexes);
        cards.forEach(function (card) {
            if (!card.id) throw new Error('牌組資料缺少穩定 ID，無法啟用選取功能。');
            if (cardsById.has(card.id)) throw new Error('牌組 ID 重複：' + card.id);
            cardsById.set(card.id, card);
        });
        cardsReady = true;
        restoreFromCurrentUrl();
        renderSelectedDecks();
        [2, 3].forEach(function (sourceNumber) { updateSourceCount(sourceNumber); });
        updateCardSelectionState();
        const params = new URL(window.location.href).searchParams;
        if (!params.has(SELECT_PARAM)) {
            setMessage('資料載入完成，共 ' + cardsById.size + ' 副牌組。', false);
        }
    }

    function cacheElements() {
        elements.container = document.querySelector('.tier-list-container');
        elements.panel = byId('selection-panel');
        elements.modeBar = byId('selection-mode-bar');
        elements.status = byId('selection-status');
        elements.drawCount = byId('draw-count');
        elements.scoreCap = byId('score-cap');
        elements.drawRepeatCount = byId('draw-repeat-count');
        elements.uniqueColors = byId('unique-colors');
        elements.uniqueSeries = byId('unique-series');
        elements.uniqueSeriesColors = byId('unique-series-colors');
        elements.exactScoreMatch = byId('exact-score-match');
        elements.sourceUrl2 = byId('source-url-2');
        elements.sourceUrl3 = byId('source-url-3');
        [1, 2, 3].forEach(function (sourceNumber) {
            elements['sourceCount' + sourceNumber] = byId('source-count-' + sourceNumber);
            elements['sourceBreakdown' + sourceNumber] = byId('source-breakdown-' + sourceNumber);
            elements['sourceStatisticsWarning' + sourceNumber] = byId('source-statistics-warning-' + sourceNumber);
        });
        elements.sourceEnabled2 = byId('source-enabled-2');
        elements.sourceEnabled3 = byId('source-enabled-3');
        elements.source2Inputs = byId('source-2-inputs');
        elements.source3Inputs = byId('source-3-inputs');
        elements.sourceQrButton2 = byId('source-qr-button-2');
        elements.sourceQrButton3 = byId('source-qr-button-3');
        elements.sourceQrFile2 = byId('source-qr-file-2');
        elements.sourceQrFile3 = byId('source-qr-file-3');
        elements.sourceDrawCount2 = byId('source-draw-count-2');
        elements.sourceDrawCount3 = byId('source-draw-count-3');
        elements.drawCountIncrement = byId('draw-count-increment');
        elements.drawCountDecrement = byId('draw-count-decrement');
        elements.scoreCapIncrement = byId('score-cap-increment');
        elements.scoreCapDecrement = byId('score-cap-decrement');
        elements.drawRepeatCountIncrement = byId('draw-repeat-count-increment');
        elements.drawRepeatCountDecrement = byId('draw-repeat-count-decrement');
        elements.source2CountIncrement = byId('source-2-count-increment');
        elements.source2CountDecrement = byId('source-2-count-decrement');
        elements.source3CountIncrement = byId('source-3-count-increment');
        elements.source3CountDecrement = byId('source-3-count-decrement');
        elements.drawResult = byId('draw-result');
        elements.resultDecks = byId('draw-result-decks');
        elements.exportButton = byId('export-selection-btn');
        elements.exportTitleDialog = byId('export-title-dialog');
        elements.exportTitleInput = byId('export-title-input');
        elements.exportTitleCancelBtn = byId('export-title-cancel-btn');
    }

    function applySelectionMode(mode) {
        selectionMode = mode === 'draw' ? 'draw' : 'view';
        elements.modeBar.querySelector('input[name="selection-mode"][value="' + selectionMode + '"]').checked = true;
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
        elements.exportTitleCancelBtn.addEventListener('click', function () {
            elements.exportTitleDialog.returnValue = 'cancel';
            elements.exportTitleDialog.close();
        });

        [1, 2, 3].forEach(function (sourceNumber) {
            const table = elements['sourceBreakdown' + sourceNumber];
            const button = document.querySelector('.source-breakdown-toggle[aria-controls="source-breakdown-' + sourceNumber + '"]');
            button.addEventListener('click', function () {
                const collapsed = table.classList.toggle('is-collapsed');
                button.setAttribute('aria-expanded', String(!collapsed));
                button.querySelector('.source-breakdown-toggle-label').textContent = collapsed ? '列表展開' : '列表收合';
            });
        });

        elements.sourceEnabled2.addEventListener('change', updateSourceInputStates);
        elements.sourceEnabled3.addEventListener('change', updateSourceInputStates);
        [2, 3].forEach(function (sourceNumber) {
            elements['sourceUrl' + sourceNumber].addEventListener('input', function () {
                updateSourceCount(sourceNumber);
            });
            updateSourceCount(sourceNumber);
        });
        bindNumberStepper(elements.drawCount, elements.drawCountIncrement, elements.drawCountDecrement);
        bindNumberStepper(elements.scoreCap, elements.scoreCapIncrement, elements.scoreCapDecrement);
        bindNumberStepper(elements.drawRepeatCount, elements.drawRepeatCountIncrement, elements.drawRepeatCountDecrement);
        bindNumberStepper(elements.sourceDrawCount2, elements.source2CountIncrement, elements.source2CountDecrement);
        bindNumberStepper(elements.sourceDrawCount3, elements.source3CountIncrement, elements.source3CountDecrement);

        elements.modeBar.addEventListener('change', function (event) {
            if (event.target.name !== 'selection-mode') return;
            applySelectionMode(event.target.value);
            setMessage(selectionMode === 'draw' ? '點選牌組圖示加入「我的牌組」，或用分數列的「全選／取消」快速選牌。' : '觀看模式：牌組連結可正常開啟。', false);
        });

        attachSourceFileInput(elements.sourceQrButton2, elements.sourceQrFile2, elements.sourceUrl2, 2);
        attachSourceFileInput(elements.sourceQrButton3, elements.sourceQrFile3, elements.sourceUrl3, 3);
        updateSourceInputStates();
        applySelectionMode('view');
    }

    function bootstrap() {
        cacheElements();
        bindEvents();
        window.addEventListener('tierlist:ready', function (event) {
            try {
                initializeCards(event.detail.cards, event.detail.seriesIndexes);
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
