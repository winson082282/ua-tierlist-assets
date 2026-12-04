(function () {
    'use strict';

    // QR Code 中心疊加的小圖示：使用線上圖庫網址，由使用者端即時載入，不隨專案發布本地檔案。
    const QR_LOGO_SRC = 'https://i.postimg.cc/pTZTct0K/MIZUONI-logo.png';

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
        throw new Error('有圖片載入失敗，請稍後重試。');
    }

    // 等待目標節點內所有 <img>（含匯出標題列的 QR Code 圖片）完成載入。
    async function waitForImagesReady(root) {
        if (!root) return;
        await Promise.all(Array.from(root.querySelectorAll('img')).map(waitForImageReady));
    }

    // 建立匯出圖片最上方的標題列：QR Code 置左、標題置中、製作日期置右。
    function buildExportHeader(options) {
        const title = (options && options.title) || '';
        const qrText = (options && options.qrText) || '';

        if (!window.QRCode) {
            throw new Error('QR Code 產生元件尚未載入，請檢查網路連線後重新整理。');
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
            throw new Error('網址過長，無法產生 QR Code。');
        }

        // 以背景圖方式疊加中心圖示：容錯等級 Q 可容忍中心區塊被圖示遮蔽，且背景圖載入失敗（例如離線）不會像 <img> 一樣擋住匯出流程。
        const qrLogo = document.createElement('div');
        qrLogo.className = 'export-header-qr-logo';
        qrLogo.style.backgroundImage = "url('" + QR_LOGO_SRC + "')";
        qrContainer.appendChild(qrLogo);

        const titleEl = document.createElement('h2');
        titleEl.className = 'export-header-title';
        titleEl.textContent = title;

        const dateEl = document.createElement('div');
        dateEl.className = 'export-header-date';
        dateEl.textContent = '製作日期: ' + buildDisplayDate();

        header.appendChild(qrContainer);
        header.appendChild(titleEl);
        header.appendChild(dateEl);
        return header;
    }

    async function exportElementToJpg(target, options) {
        if (!target) throw new Error('圖片匯出目標不存在。');
        if (typeof window.html2canvas !== 'function') {
            throw new Error('圖片匯出元件尚未載入。');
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
        buildExportHeader: buildExportHeader
    };
}());

