/**
 * ==========================================================================
 * ATEST PLATFORMASI — FAYLDAN TEST IMPORT QILISH PARSERI (js/importer.js)
 * Versiya: 7.0 — .TXT, .DOCX va .PDF fayllarni o'qish, ? / + / - maxsus formatini
 * tahlil qilish, O'zbek lotin/kirill hamda maxsus apostroflarni qo'llab-quvvatlash,
 * skanerlangan PDF (OCR) aniqlash va xavfsiz (XSS-safe) tahlil mexanizmi.
 * ==========================================================================
 */

const AtestImporter = {
    ALLOWED_EXTENSIONS: ["txt", "docx", "pdf"],

    getFileExtension(fileName) {
        const clean = String(fileName || "").trim().toLowerCase();
        const parts = clean.split(".");
        return parts.length > 1 ? parts.pop() : "";
    },

    deriveQuizTitleFromFileName(fileName) {
        const raw = String(fileName || "Import qilingan test").trim();
        const withoutExt = raw.replace(/\.(txt|docx|pdf)$/i, "").trim();
        return withoutExt || "Import qilingan test";
    },

    validateFile(file) {
        if (!file) {
            throw new Error("Iltimos, yuklash uchun fayl tanlang!");
        }
        const ext = this.getFileExtension(file.name);
        if (!this.ALLOWED_EXTENSIONS.includes(ext)) {
            throw new Error("Faqat .TXT, .DOCX va .PDF formatdagi fayllarni yuklash mumkin!");
        }
        const maxMb = (typeof ATEST_CONFIG !== "undefined" && ATEST_CONFIG.MAX_IMPORT_FILE_SIZE_MB) || 25;
        if (file.size > maxMb * 1024 * 1024) {
            throw new Error(`Fayl hajmi juda katta! Maksimal ruxsat etilgan hajm: ${maxMb} MB.`);
        }
        if (file.size === 0) {
            throw new Error("Tanlangan fayl bo‘sh!");
        }
        return ext;
    },

    /**
     * Apostroflar, maxsus tire va bo'shliqlarni normallashtirish (O'zbek lotin, kirill, ingliz)
     */
    normalizeTextContent(rawText) {
        if (!rawText) return "";
        return String(rawText)
            .replace(/\r\n/g, "\n")
            .replace(/\r/g, "\n")
            .replace(/\u00A0/g, " ")
            .replace(/[\u2018\u2019\u02BB\u02BC\u0060\u00B4]/g, "‘")
            .replace(/[\u201C\u201D]/g, '"');
    },

    /**
     * 1. .TXT FAYLDAN MATNNI O'QISH (UTF-8 va Windows-1251/Kirill auto-detect bilan)
     */
    async extractTextFromTxt(file) {
        const buffer = await file.arrayBuffer();
        const uint8 = new Uint8Array(buffer);
        let text = new TextDecoder("utf-8", { fatal: false }).decode(uint8);
        // Agar fayl Windows-1251 (eski kirill) kodirovkasida saqlangan bo'lsa va replacement belgilari chiqsa:
        if (text.includes("\uFFFD")) {
            try {
                text = new TextDecoder("windows-1251").decode(uint8);
            } catch (e) {}
        }
        return text;
    },

    /**
     * 2. .DOCX FAYLDAN MATNNI O'QISH
     * - 1-usul: Mammoth.js (agar yuklangan bo'lsa)
     * - 2-usul: Native ZIP + word/document.xml parser (offline va CDN bo'lmaganda ham 100% ishlaydi!)
     */
    async extractTextFromDocx(file) {
        const arrayBuffer = await file.arrayBuffer();

        // 1-usul: Native DOCX XML unarchiver (paragraflar, qator uzilishlari va jadvallarni aniq tartibda ajratadi)
        try {
            const xmlText = await this._extractDocxXmlNative(arrayBuffer);
            if (xmlText && xmlText.trim().length > 0) {
                return xmlText;
            }
        } catch (e) {
            console.warn("[ATest DOCX] Native XML ajratishda ogohlantirish:", e);
        }

        // 2-usul: Mammoth.js zaxirasi
        if (typeof window !== "undefined" && window.mammoth && typeof window.mammoth.extractRawText === "function") {
            const res = await window.mammoth.extractRawText({ arrayBuffer });
            if (res && res.value) {
                return res.value;
            }
        }

        throw new Error("DOCX fayl ichidan matnni o‘qib bo‘lmadi. Fayl shikastlanmaganini tekshiring.");
    },

    /**
     * Native ZIP Central Directory o'quvchi va word/document.xml dekompressori (DecompressionStream API)
     */
    async _extractDocxXmlNative(arrayBuffer) {
        const bytes = new Uint8Array(arrayBuffer);
        const view = new DataView(arrayBuffer);

        // Local file headers orqali "word/document.xml" ni qidiramiz
        let offset = 0;
        while (offset + 30 < bytes.length) {
            const sig = view.getUint32(offset, true);
            if (sig !== 0x04034b50) {
                break;
            }
            const bitFlag = view.getUint16(offset + 6, true);
            const compressionMethod = view.getUint16(offset + 8, true);
            let compressedSize = view.getUint32(offset + 18, true);
            const fileNameLen = view.getUint16(offset + 26, true);
            const extraLen = view.getUint16(offset + 28, true);

            const fileNameBytes = bytes.subarray(offset + 30, offset + 30 + fileNameLen);
            const fileName = new TextDecoder("utf-8").decode(fileNameBytes);
            const dataStart = offset + 30 + fileNameLen + extraLen;

            // Agar bit 3 (Data Descriptor) yoqilgan bo'lsa va compressedSize 0 bo'lsa, Central Directory dan topamiz
            if ((bitFlag & 0x0008) !== 0 && compressedSize === 0) {
                compressedSize = this._findCompressedSizeInCentralDir(bytes, view, fileName);
            }

            if (fileName === "word/document.xml") {
                const compressedData = bytes.subarray(dataStart, dataStart + compressedSize);
                let xmlStr = "";
                if (compressionMethod === 0) {
                    xmlStr = new TextDecoder("utf-8").decode(compressedData);
                } else if (compressionMethod === 8 && typeof DecompressionStream !== "undefined") {
                    const ds = new DecompressionStream("deflate-raw");
                    const writer = ds.writable.getWriter();
                    writer.write(compressedData);
                    writer.close();
                    const decompressedBuf = await new Response(ds.readable).arrayBuffer();
                    xmlStr = new TextDecoder("utf-8").decode(decompressedBuf);
                }
                if (xmlStr) {
                    return this._parseWordDocumentXmlToLines(xmlStr);
                }
            }

            if (compressedSize === 0) break;
            offset = dataStart + compressedSize;
        }
        return "";
    },

    _findCompressedSizeInCentralDir(bytes, view, targetName) {
        // End of Central Directory (0x06054b50) ni oxiridan qidiramiz
        for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
            if (view.getUint32(i, true) === 0x06054b50) {
                const cdOffset = view.getUint32(i + 16, true);
                const totalEntries = view.getUint16(i + 10, true);
                let ptr = cdOffset;
                for (let e = 0; e < totalEntries && ptr + 46 < bytes.length; e++) {
                    if (view.getUint32(ptr, true) !== 0x02014b50) break;
                    const compSize = view.getUint32(ptr + 20, true);
                    const fnLen = view.getUint16(ptr + 28, true);
                    const extLen = view.getUint16(ptr + 30, true);
                    const cmtLen = view.getUint16(ptr + 32, true);
                    const fn = new TextDecoder("utf-8").decode(bytes.subarray(ptr + 46, ptr + 46 + fnLen));
                    if (fn === targetName) return compSize;
                    ptr += 46 + fnLen + extLen + cmtLen;
                }
                break;
            }
        }
        return 0;
    },

    _parseWordDocumentXmlToLines(xmlStr) {
        if (typeof DOMParser !== "undefined") {
            try {
                const doc = new DOMParser().parseFromString(xmlStr, "application/xml");
                const paragraphs = doc.getElementsByTagName("w:p");
                if (paragraphs && paragraphs.length > 0) {
                    const lines = [];
                    for (let i = 0; i < paragraphs.length; i++) {
                        const p = paragraphs[i];
                        let pText = "";
                        const childNodes = p.getElementsByTagName("*");
                        for (let j = 0; j < childNodes.length; j++) {
                            const node = childNodes[j];
                            if (node.tagName === "w:t") {
                                pText += node.textContent || "";
                            } else if (node.tagName === "w:br" || node.tagName === "w:cr") {
                                pText += "\n";
                            } else if (node.tagName === "w:tab") {
                                pText += " ";
                            }
                        }
                        if (pText.trim()) {
                            lines.push(pText);
                        }
                    }
                    if (lines.length > 0) return lines.join("\n");
                }
            } catch (e) {}
        }

        // Regex fallback
        return xmlStr
            .replace(/<w:br[^>]*\/?>/gi, "\n")
            .replace(/<\/w:p>/gi, "\n")
            .replace(/<\/w:tr>/gi, "\n")
            .replace(/<w:tab[^>]*\/?>/gi, " ")
            .replace(/<[^>]+>/g, "")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'");
    },

    /**
     * 3. .PDF FAYLDAN MATNNI O'QISH VA SKANERLANGAN PDF (OCR) HOLATINI ANIQLASH
     */
    async extractTextFromPdf(file, onProgress = null) {
        const arrayBuffer = await file.arrayBuffer();

        // 1-usul: PDF.js (window.pdfjsLib) mavjud bo'lsa sahifama-sahifa koordinata tartibida o'qiymiz
        if (typeof window !== "undefined" && window.pdfjsLib) {
            try {
                const loadingTask = window.pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
                const pdf = await loadingTask.promise;
                const totalPages = pdf.numPages || 0;
                const pageTexts = [];
                let totalExtractedChars = 0;

                for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
                    if (typeof onProgress === "function") {
                        onProgress(Math.round((pageNum / totalPages) * 80), `PDF sahifalari o‘qilmoqda (${pageNum}/${totalPages})...`);
                    }
                    const page = await pdf.getPage(pageNum);
                    const textContent = await page.getTextContent();
                    const items = textContent.items || [];

                    // Y koordinata bo'yicha qatorlarni tartiblash (ustun yoki ketma-ket variantlar buzilmasligi uchun)
                    let lastY = null;
                    let pageLines = [];
                    let currentLine = "";

                    items.forEach(item => {
                        const str = item.str || "";
                        const y = item.transform ? Math.round(item.transform[5]) : null;
                        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
                            if (currentLine.trim()) pageLines.push(currentLine.trim());
                            currentLine = str;
                        } else {
                            currentLine += (currentLine && !currentLine.endsWith(" ") && !str.startsWith(" ") ? " " : "") + str;
                        }
                        if (y !== null) lastY = y;
                    });
                    if (currentLine.trim()) pageLines.push(currentLine.trim());

                    const joinedPage = pageLines.join("\n");
                    totalExtractedChars += joinedPage.replace(/\s+/g, "").length;
                    pageTexts.push(joinedPage);

                    // UI bloklanmasligi uchun har 5 sahifada yield qilamiz
                    if (pageNum % 5 === 0) {
                        await new Promise(r => setTimeout(r, 0));
                    }
                }

                if (totalPages > 0 && totalExtractedChars < 15) {
                    throw new Error("OCR_REQUIRED: Ushbu PDF fayl skanerlangan rasm ko‘rinishida. Matn qatlami topilmadi — iltimos, matnli PDF, DOCX yoki TXT fayl yuklang (yoki OCR dasturidan o‘tkazing).");
                }

                return pageTexts.join("\n\n");
            } catch (err) {
                if (String(err.message || "").includes("OCR_REQUIRED")) {
                    throw err;
                }
            }
        }

        // 2-usul: Native PDF Stream Decompressor (FlateDecode BT..ET text operatorlari orqali offline zaxira)
        const nativeText = await this._extractPdfStreamsNative(arrayBuffer);
        if (!nativeText || nativeText.replace(/\s+/g, "").length < 15) {
            throw new Error("OCR_REQUIRED: Ushbu PDF fayl skanerlangan rasm ko‘rinishida yoki matn qatlami mavjud emas. Iltimos, matnli PDF, DOCX yoki TXT fayl yuklang.");
        }
        return nativeText;
    },

    async _extractPdfStreamsNative(arrayBuffer) {
        const bytes = new Uint8Array(arrayBuffer);
        const rawLatin = new TextDecoder("latin1").decode(bytes);
        const extractedChunks = [];

        // PDF stream ... endstream bloklarini topamiz
        const streamRegex = /stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g;
        let match;
        while ((match = streamRegex.exec(rawLatin)) !== null) {
            const rawStreamStr = match[1];
            const streamBytes = new Uint8Array(rawStreamStr.length);
            for (let i = 0; i < rawStreamStr.length; i++) {
                streamBytes[i] = rawStreamStr.charCodeAt(i) & 0xff;
            }

            let decodedContent = "";
            if (typeof DecompressionStream !== "undefined") {
                try {
                    const ds = new DecompressionStream("deflate");
                    const writer = ds.writable.getWriter();
                    writer.write(streamBytes);
                    writer.close();
                    const buf = await new Response(ds.readable).arrayBuffer();
                    decodedContent = new TextDecoder("utf-8", { fatal: false }).decode(buf);
                } catch (e) {
                    decodedContent = rawStreamStr;
                }
            } else {
                decodedContent = rawStreamStr;
            }

            if (decodedContent.includes("BT") && decodedContent.includes("ET")) {
                const btBlocks = decodedContent.match(/BT[\s\S]*?ET/g) || [];
                btBlocks.forEach(block => {
                    const lines = [];
                    const tjMatches = block.match(/\((?:\\.|[^\\)])*\)\s*Tj|\[[\s\S]*?\]\s*TJ/g) || [];
                    tjMatches.forEach(m => {
                        const strParts = m.match(/\((?:\\.|[^\\)])*\)/g) || [];
                        const lineStr = strParts.map(s =>
                            s.slice(1, -1)
                             .replace(/\\n/g, "\n")
                             .replace(/\\r/g, "\r")
                             .replace(/\\\(/g, "(")
                             .replace(/\\\)/g, ")")
                             .replace(/\\\\/g, "\\")
                        ).join("");
                        if (lineStr.trim()) lines.push(lineStr);
                    });
                    if (lines.length > 0) extractedChunks.push(lines.join("\n"));
                });
            }
        }
        return extractedChunks.join("\n");
    },

    /**
     * 8.2 & 8.3. MAXSUS FORMAT (? savol, + to'g'ri javob, - noto'g'ri javob) PARSERI
     * Qo'llab-quvvatlaydi:
     * - Savol boshida ? belgisi (? 1. Savol yoki ? Savol)
     * - To'g'ri javob oldida + belgisi
     * - Noto'g'ri javob oldida - belgisi (oddiy minus, en-dash, em-dash)
     * - Ustun shaklida (bir qatorda bir nechta + / - variantlar) yoki ketma-ket qatorlarda yozilgan variantlar
     * - Ko'p qatorli savollar va variantlar
     */
    async parseFormattedQuizText(rawText, onProgress = null) {
        const normalized = this.normalizeTextContent(rawText);

        // Agar bir qatorda ustun shaklida bir nechta variantlar yozilgan bo'lsa (masalan: "- Variant A   + Variant B   - Variant C")
        // ularni alohida qatorlarga ajratamiz:
        const preSplitText = normalized
            .replace(/([^\n])\s{2,}([+\-\u2013\u2014]\s+\S)/g, "$1\n$2")
            .replace(/([^\n])\t+([+\-\u2013\u2014]\s*\S)/g, "$1\n$2");

        const rawLines = preSplitText.split("\n");
        const parsedQuestions = [];
        let currentQ = null;
        let currentTarget = null; // 'question' yoki 'option'

        const totalLines = rawLines.length;

        for (let i = 0; i < totalLines; i++) {
            if (i > 0 && i % 800 === 0) {
                if (typeof onProgress === "function") {
                    onProgress(85 + Math.round((i / totalLines) * 14), `Savollar tahlil qilinmoqda (${parsedQuestions.length} ta)...`);
                }
                await new Promise(r => setTimeout(r, 0));
            }

            const line = rawLines[i].trim();
            if (!line) continue;

            // 1. Yangi savol: '?' bilan boshlansa (yoki '1. ? Savol' ko'rinishida bo'lsa)
            const qMatch = line.match(/^(?:(\d+)\s*[.)]\s*)?\?\s*(.*)$/);
            if (qMatch) {
                if (currentQ) {
                    parsedQuestions.push(this._finalizeParsedQuestion(currentQ, parsedQuestions.length + 1));
                }
                let qBody = (qMatch[2] || "").trim();
                // Agar '? 1. Hujayrada...' ko'rinishida savol raqami ? dan keyin kelgan bo'lsa, raqamni tozalaymiz (tartib saqlanadi)
                qBody = qBody.replace(/^\d+\s*[.)]\s*/, "").trim();

                currentQ = {
                    id: "q_imp_" + Date.now() + "_" + (parsedQuestions.length + 1) + "_" + Math.floor(Math.random() * 1000),
                    question_text: qBody,
                    options: []
                };
                currentTarget = "question";
                continue;
            }

            // 2. To'g'ri javob varianti: '+' bilan boshlansa
            const plusMatch = line.match(/^\+\s*(.*)$/);
            if (plusMatch && currentQ) {
                const optText = (plusMatch[1] || "").trim();
                currentQ.options.push({
                    id: "opt_imp_" + Date.now() + "_" + currentQ.options.length + "_" + Math.floor(Math.random() * 1000),
                    text: optText,
                    is_correct: true
                });
                currentTarget = "option";
                continue;
            }

            // 3. Noto'g'ri javob varianti: '-', '–', '—' bilan boshlansa
            const minusMatch = line.match(/^[\-\u2013\u2014\u2212]\s*(.*)$/);
            if (minusMatch && currentQ) {
                const optText = (minusMatch[1] || "").trim();
                currentQ.options.push({
                    id: "opt_imp_" + Date.now() + "_" + currentQ.options.length + "_" + Math.floor(Math.random() * 1000),
                    text: optText,
                    is_correct: false
                });
                currentTarget = "option";
                continue;
            }

            // 4. Davom etuvchi qator (ko'p qatorli savol yoki ko'p qatorli variant matni)
            if (currentQ) {
                if (currentTarget === "option" && currentQ.options.length > 0) {
                    const lastOpt = currentQ.options[currentQ.options.length - 1];
                    lastOpt.text = (lastOpt.text ? lastOpt.text + " " : "") + line;
                } else {
                    currentQ.question_text = (currentQ.question_text ? currentQ.question_text + " " : "") + line;
                }
            }
        }

        if (currentQ) {
            parsedQuestions.push(this._finalizeParsedQuestion(currentQ, parsedQuestions.length + 1));
        }

        // Statistikani hisoblash
        let totalCorrectOptions = 0;
        let errorQuestionsCount = 0;

        parsedQuestions.forEach(q => {
            const cCount = q.options.filter(o => o.is_correct).length;
            totalCorrectOptions += cCount;
            if (q.has_error) {
                errorQuestionsCount++;
            }
        });

        return {
            questions: parsedQuestions,
            totalQuestions: parsedQuestions.length,
            totalCorrectOptions,
            errorQuestionsCount,
            validQuestionsCount: parsedQuestions.length - errorQuestionsCount
        };
    },

    _finalizeParsedQuestion(qObj, orderNum) {
        const errors = [];
        const cleanQText = String(qObj.question_text || "").trim();
        if (!cleanQText) {
            errors.push("Savol matni bo‘sh");
        }

        // Bo'sh variantlarni filtrlaymiz, lekin kamida 2 ta variant qolishini tekshiramiz
        let opts = Array.isArray(qObj.options) ? qObj.options.map(o => ({
            ...o,
            text: String(o.text || "").trim()
        })) : [];

        if (opts.length < 2) {
            errors.push(`Variantlar soni kam (${opts.length} ta, kamida 2 ta bo‘lishi kerak)`);
            while (opts.length < 2) {
                opts.push({
                    id: "opt_imp_pad_" + Date.now() + "_" + opts.length + "_" + Math.floor(Math.random() * 1000),
                    text: "",
                    is_correct: false
                });
            }
        }

        if (opts.length > 10) {
            errors.push(`Variantlar soni 10 tadan ko‘p (${opts.length} ta, birinchi 10 tasi olindi)`);
            opts = opts.slice(0, 10);
        }

        if (opts.some(o => !o.text)) {
            errors.push("Bo‘sh javob varianti mavjud");
        }

        const correctCount = opts.filter(o => o.is_correct).length;
        if (correctCount === 0) {
            errors.push("To‘g‘ri javob (+) belgilanmagan");
        }

        return {
            id: qObj.id,
            order_number: orderNum,
            question_text: cleanQText,
            options: opts,
            has_error: errors.length > 0,
            error_reasons: errors
        };
    },

    /**
     * Faylni to'liq o'qish va tahlil qilish (Main Entry Point)
     */
    async parseFile(file, onProgress = null) {
        const ext = this.validateFile(file);
        const suggestedTitle = this.deriveQuizTitleFromFileName(file.name);

        if (typeof onProgress === "function") {
            onProgress(15, `"${file.name}" fayli o‘qilmoqda...`);
        }

        let rawText = "";
        if (ext === "txt") {
            rawText = await this.extractTextFromTxt(file);
        } else if (ext === "docx") {
            rawText = await this.extractTextFromDocx(file);
        } else if (ext === "pdf") {
            rawText = await this.extractTextFromPdf(file, onProgress);
        }

        if (!rawText || !rawText.trim()) {
            throw new Error("Fayl ichidan matn topilmadi!");
        }

        if (typeof onProgress === "function") {
            onProgress(82, "Savollar va javob variantlari ajratilmoqda...");
        }

        const parsed = await this.parseFormattedQuizText(rawText, onProgress);

        if (parsed.totalQuestions === 0) {
            throw new Error(
                "Faylda '?' belgisi bilan boshlanuvchi savollar topilmadi! Iltimos, savol oldiga '?', to‘g‘ri javob oldiga '+', noto‘g‘ri javob oldiga '-' belgisini qo‘ying."
            );
        }

        if (typeof onProgress === "function") {
            onProgress(100, "Tahlil yakunlandi!");
        }

        return {
            fileName: file.name,
            fileSize: file.size,
            fileExt: ext.toUpperCase(),
            suggestedTitle,
            ...parsed
        };
    }
};
