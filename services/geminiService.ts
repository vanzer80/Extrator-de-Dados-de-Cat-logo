import { GoogleGenAI, Type } from "@google/genai";
import * as pdfjsLib from 'pdfjs-dist';
import { ProductData } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://aistudiocdn.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.mjs`;

// --- Configuration for Backend Processing ---
const CONCURRENT_WORKERS = 4; // Number of parallel page processing workers.
const MAX_IMAGE_DIMENSION = 2048; // Max width/height for images sent to the API.
const IMAGE_QUALITY = 0.9; // PNG quality for blob conversion.

const geminiResponseSchema = {
    type: Type.ARRAY,
    items: {
      type: Type.OBJECT,
      properties: {
        produto_nome: { type: Type.STRING, description: 'The main name of the product.' },
        modelo: { type: Type.STRING, description: 'The model number or name.', nullable: true },
        codigo: { type: Type.STRING, description: 'The product code, if available.', nullable: true },
        categoria: { type: Type.STRING, description: "The section/category title from the page, like 'MOTOR RENTAL POWER'.", nullable: true },
        descricao: { type: Type.STRING, description: 'Any descriptive paragraph text associated with the product.', nullable: true },
        especificacoes: {
          type: Type.ARRAY,
          description: 'An array of key-value pairs from technical spec tables or lists. Keys should be the exact label from the PDF.',
          items: {
            type: Type.OBJECT,
            properties: {
              key: { type: Type.STRING, description: "The specification's name or label (e.g., 'Power')." },
              value: { type: Type.STRING, description: "The specification's value (e.g., '1200W')." },
            },
            required: ['key', 'value'],
          }
        },
        avisos: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'An array for any warnings, like "tabela_complexa".'
        },
      },
      required: ['produto_nome', 'especificacoes', 'avisos'],
    },
};

/**
 * Resizes a canvas if its dimensions exceed the maximum allowed.
 * @param canvas The original canvas element.
 * @param maxDimension The maximum width or height.
 * @returns A new, resized canvas, or the original if no resizing was needed.
 */
function getResizedCanvas(canvas: HTMLCanvasElement, maxDimension: number): HTMLCanvasElement {
    const { width, height } = canvas;
    if (width <= maxDimension && height <= maxDimension) {
        return canvas;
    }

    const scale = Math.min(maxDimension / width, maxDimension / height);
    const newWidth = Math.floor(width * scale);
    const newHeight = Math.floor(height * scale);

    const resizedCanvas = document.createElement('canvas');
    resizedCanvas.width = newWidth;
    resizedCanvas.height = newHeight;
    
    const ctx = resizedCanvas.getContext('2d');
    if (!ctx) return canvas; 

    ctx.drawImage(canvas, 0, 0, newWidth, newHeight);
    return resizedCanvas;
}

async function fileToBase64(file: Blob): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            if (typeof reader.result === 'string') {
                resolve(reader.result.split(',')[1]);
            } else {
                reject(new Error("Failed to read file as base64 string."));
            }
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

async function extractDataFromPage(
    pageImageBlob: Blob,
    logUpdater: (message: string) => void
): Promise<any[]> {
    const base64Image = await fileToBase64(pageImageBlob);
    
    const MAX_RETRIES = 5;
    const INITIAL_BACKOFF_MS = 5000;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
            const imagePart = { inlineData: { data: base64Image, mimeType: "image/png" } };
            const geminiPrompt = `You are an expert data extraction system specialized in product catalogs. Your task is to analyze the provided image of a catalog page and extract information for ALL products visible. Your response MUST be a valid JSON that strictly conforms to the provided schema. For each product, adhere strictly to the schema. If a field is not present, use null or an empty object/array where appropriate. DO NOT invent, infer, translate or normalize data. Preserve the exact casing, wording, and units from the source. If the page contains no product information, return an empty array []. Your entire response MUST BE the JSON array or object, with no surrounding text, explanations, or markdown formatting.`;
            const result = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: [{ parts: [{ text: geminiPrompt }, imagePart] }],
                config: {
                    responseMimeType: "application/json",
                    responseSchema: geminiResponseSchema,
                    temperature: 0.1,
                }
            });
            const jsonText = result.text.trim();
            
            try {
                const parsed = JSON.parse(jsonText);
                return Array.isArray(parsed) ? parsed : [];
            } catch (e) {
                console.error("Failed to parse JSON from AI:", jsonText);
                throw new Error("Received malformed JSON from the API.");
            }
        } catch (e) {
            const errorMessage = e instanceof Error ? e.message : String(e);
            const isRateLimitError = errorMessage.includes('429') || 
                                     errorMessage.includes('RESOURCE_EXHAUSTED') ||
                                     errorMessage.includes('rate_limit_exceeded');

            if (attempt < MAX_RETRIES - 1 && isRateLimitError) {
                const delay = INITIAL_BACKOFF_MS * Math.pow(2, attempt) + Math.random() * 1000;
                logUpdater(`    - ⚠️ Rate limit hit. Retrying in ${Math.round(delay/1000)}s... (Attempt ${attempt + 1}/${MAX_RETRIES})`);
                await new Promise(resolve => setTimeout(resolve, delay));
            } else {
                console.error(`API call failed after ${attempt + 1} attempts:`, e);
                throw e; 
            }
        }
    }
    throw new Error("Exceeded maximum retries for API call.");
}

export const extractDataFromPdfs = async (
  files: File[],
  logUpdater: (message: string) => void,
  dataUpdater: (data: ProductData[]) => void
) => {
    interface PageProcessingTask {
        file: File;
        pageNum: number;
        pdfDoc: pdfjsLib.PDFDocumentProxy;
    }

    const tasks: PageProcessingTask[] = [];
    let totalPages = 0;

    logUpdater("Inspecting PDF files...");
    for (const file of files) {
        try {
            const arrayBuffer = await file.arrayBuffer();
            const pdfDoc = await pdfjsLib.getDocument(arrayBuffer).promise;
            totalPages += pdfDoc.numPages;
            for (let i = 1; i <= pdfDoc.numPages; i++) {
                tasks.push({ file, pageNum: i, pdfDoc });
            }
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            logUpdater(`❌ Failed to load ${file.name}. Skipping. Error: ${errorMessage}`);
        }
    }
    logUpdater(`Found a total of ${totalPages} pages across ${files.length} file(s). Starting concurrent extraction...`);

    let processedPages = 0;

    const worker = async () => {
        while (tasks.length > 0) {
            const task = tasks.shift();
            if (!task) continue;

            const { file, pageNum, pdfDoc } = task;
            const logPrefix = `[${file.name} - Page ${pageNum}/${pdfDoc.numPages}]`;

            try {
                const page = await pdfDoc.getPage(pageNum);
                const viewport = page.getViewport({ scale: 1.5 });
                
                const canvas = document.createElement('canvas');
                const context = canvas.getContext('2d');
                if (!context) throw new Error("Could not get canvas context.");
                canvas.height = viewport.height;
                canvas.width = viewport.width;
                
                await page.render({ canvasContext: context, viewport: viewport }).promise;

                const finalCanvas = getResizedCanvas(canvas, MAX_IMAGE_DIMENSION);
                
                const pageImageBlob = await new Promise<Blob | null>(resolve => finalCanvas.toBlob(resolve, 'image/png', IMAGE_QUALITY));
                if (!pageImageBlob) throw new Error("Could not create image blob from canvas.");

                const extractedItems = await extractDataFromPage(pageImageBlob, logUpdater);
                
                if (extractedItems && extractedItems.length > 0) {
                    const base64Image = finalCanvas.toDataURL('image/png');
                    const productsWithProvenance: ProductData[] = extractedItems.map((item, index) => ({
                        ...item,
                        origem: { source_pdf: file.name, page: pageNum },
                        imagens: [{
                            filename: `${file.name}-page${pageNum}.png`,
                            page: pageNum,
                            hash: `item-${index}`,
                            base64: base64Image,
                        }],
                    }));

                    dataUpdater(productsWithProvenance);
                    logUpdater(`  - ✅ ${logPrefix} Found ${extractedItems.length} item(s).`);
                } else {
                    logUpdater(`  - ℹ️ ${logPrefix} No items found on page.`);
                }
            } catch (e) {
                const errorMessage = e instanceof Error ? e.message : String(e);
                logUpdater(`  - ❌ ${logPrefix} Error processing page: ${errorMessage}. Skipping.`);
            } finally {
                processedPages++;
                logUpdater(`Progress: ${processedPages} of ${totalPages} pages processed.`);
            }
        }
    };

    const workerPromises = Array.from({ length: CONCURRENT_WORKERS }, worker);
    await Promise.all(workerPromises);
};