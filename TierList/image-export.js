(function () {
    'use strict';

    // QR Code 中心疊加的小圖示：使用線上圖庫網址，由使用者端即時載入，不隨專案發布本地檔案。
    const QR_LOGO_SRC = 'https://cdn.jsdelivr.net/gh/winson082282/ua-tierlist-assets@main/BrandImage/MIZUONI-logo.webp';

    function decodeExportText(text) {
        if (typeof window.decodeDisplayText === 'function') {
            return window.decodeDisplayText(text);
        }
        return String(text == null ? '' : text);
    }

    function createExportError(message) {
        return new Error(decodeExportText(message));
    }

    function setOptionalBackgroundImage(element, url, removeOnError) {
        if (!element) return;
        element.dataset.optionalBackgroundImage = url;
        element.dataset.optionalBackgroundRemoveOnError = removeOnError ? 'true' : 'false';
    }

    async function waitForOptionalBackgroundImage(element) {
        const url = element.dataset.optionalBackgroundImage;
        if (!url) return;

        const image = new Image();
        image.crossOrigin = 'anonymous';
        const loaded = await new Promise(function (resolve) {
            const timeout = setTimeout(function () { resolve(false); }, 5000);
            image.onload = function () {
                clearTimeout(timeout);
                resolve(image.naturalWidth > 0);
            };
            image.onerror = function () {
                clearTimeout(timeout);
                resolve(false);
            };
            image.src = url;
        });

        if (loaded) {
            element.style.backgroundImage = 'url("' + url + '")';
        } else {
            console.warn('匯出時背景圖片載入失敗，將略過該圖片：', url);
            if (element.dataset.optionalBackgroundRemoveOnError === 'true') {
                element.remove();
            }
        }
        delete element.dataset.optionalBackgroundImage;
        delete element.dataset.optionalBackgroundRemoveOnError;
    }

    // 產生 YYYYMMDD_HHmm 格式的時間戳記，供各匯出功能的檔名共用。
    function buildTimestampSuffix() {
        const pad = n => String(n).padStart(2, '0');
        const now = new Date();
        return now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '_' + pad(now.getHours()) + pad(now.getMinutes());
    }

    // 產生 yyyy/MM/dd 格式的日期字串，供匯出圖片標題列的「製作日期」顯示用。
    function buildDisplayDate() {
        const pad = n => String(n).padStart(2, '0');
        const now = new Date();
        return now.getFullYear() + '/' + pad(now.getMonth() + 1) + '/' + pad(now.getDate());
    }

    async function waitForImageReady(image) {
        if (!image.getAttribute('src') && !image.getAttribute('srcset')) return;

        for (let attempt = 0; attempt < 50; attempt++) {
            if (image.naturalWidth > 0) return;
            await new Promise(function (resolve) { setTimeout(resolve, 100); });
            if (image.naturalWidth > 0) return;
            if (image.complete) break;
        }

        console.warn('匯出時圖片載入失敗，將略過該圖片：', image.currentSrc || image.src);
        image.onerror = null;
        image.removeAttribute('onerror');
        image.removeAttribute('srcset');
        image.removeAttribute('src');
        image.style.visibility = 'hidden';
    }

    // 等待匯出圖片載入；略過失敗的圖片並保留其版面空間。
    async function waitForImagesReady(root) {
        if (!root) return;
        const requiredImages = Array.from(root.querySelectorAll('img')).map(waitForImageReady);
        const optionalBackgrounds = Array.from(root.querySelectorAll('[data-optional-background-image]'));
        if (root.matches && root.matches('[data-optional-background-image]')) {
            optionalBackgrounds.unshift(root);
        }
        await Promise.all(requiredImages.concat(optionalBackgrounds.map(waitForOptionalBackgroundImage)));
    }

    // 建立匯出圖片最上方的標題列：QR Code 置左、標題置中、日期置右。
    function buildExportHeader(options) {
        const title = (options && options.title) || '';
        const qrText = (options && options.qrText) || '';
        const dateLabel = (options && options.dateLabel) || '製作日期';
        const date = (options && options.date) || buildDisplayDate();

        if (!window.QRCode) {
            throw createExportError('QR Code 產生元件尚未載入，請檢查網路連線後重新整理。');
        }

        const header = document.createElement('div');
        header.className = 'export-header';

        const qrContainer = document.createElement('div');
        qrContainer.className = 'export-header-qr';
        try {
            // eslint-disable-next-line no-new
            new window.QRCode(qrContainer, {
                text: qrText,
                width: 512,
                height: 512,
                correctLevel: window.QRCode.CorrectLevel.Q
            });
        } catch (error) {
            throw createExportError('網址過長，無法產生 QR Code。');
        }

        // 中心圖示為可選背景；載入失敗時移除，保留完整 QR Code。
        const qrLogo = document.createElement('div');
        qrLogo.className = 'export-header-qr-logo';
        setOptionalBackgroundImage(qrLogo, QR_LOGO_SRC, true);
        qrContainer.appendChild(qrLogo);

        const titleEl = document.createElement('h2');
        titleEl.className = 'export-header-title';
        titleEl.textContent = decodeExportText(title);

        const dateEl = document.createElement('div');
        dateEl.className = 'export-header-date';
        dateEl.textContent = decodeExportText(dateLabel + ': ' + date);

        header.appendChild(qrContainer);
        header.appendChild(titleEl);
        header.appendChild(dateEl);
        return header;
    }

    async function exportElementToJpg(target, options) {
        if (!target) throw createExportError('圖片匯出目標不存在。');
        if (typeof window.html2canvas !== 'function') {
            throw createExportError('圖片匯出元件尚未載入。');
        }

        const renderOptions = {
            useCORS: true,
            backgroundColor: options.backgroundColor,
            scale: 1.3
        };
        if (options.windowWidth !== undefined) {
            renderOptions.windowWidth = options.windowWidth;
        }
        const canvas = await window.html2canvas(target, renderOptions);
        const link = document.createElement('a');
        link.download = options.filename;
        link.href = canvas.toDataURL('image/jpeg', 0.9);
        document.body.appendChild(link);
        try {
            link.click();
        } finally {
            document.body.removeChild(link);
        }
    }

    window.TierListImageExport = {
        exportElementToJpg: exportElementToJpg,
        exportElementToPng: exportElementToJpg,
        buildTimestampSuffix: buildTimestampSuffix,
        buildDisplayDate: buildDisplayDate,
        waitForImagesReady: waitForImagesReady,
        buildExportHeader: buildExportHeader,
        setOptionalBackgroundImage: setOptionalBackgroundImage
    };
}());

