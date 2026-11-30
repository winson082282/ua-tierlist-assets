(function () {
    'use strict';

    async function exportElementToPng(target, options) {
        if (!target) throw new Error('圖片匯出目標不存在。');
        if (typeof window.html2canvas !== 'function') {
            throw new Error('圖片匯出元件尚未載入。');
        }

        const canvas = await window.html2canvas(target, {
            useCORS: true,
            backgroundColor: options.backgroundColor,
            scale: 2
        });
        const link = document.createElement('a');
        link.download = options.filename;
        link.href = canvas.toDataURL('image/png');
        document.body.appendChild(link);
        try {
            link.click();
        } finally {
            document.body.removeChild(link);
        }
    }

    window.TierListImageExport = {
        exportElementToPng: exportElementToPng
    };
}());
