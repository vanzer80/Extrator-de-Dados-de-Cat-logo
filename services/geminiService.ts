import { GoogleGenAI, Type } from "@google/genai";
import { ProductData, PageTask } from "../types";
import { renderPdfPages } from '../utils/pageParser';

const CONCURRENT_WORKERS = 5;

const apiKey = process.env.API_KEY;
if (!apiKey) {
  throw new Error("API_KEY environment variable not set. Please create a .env.local file and add your API key.");
}
const ai = new GoogleGenAI({ apiKey });

// --- Type Definitions ---
interface BoundingBox {
    x: number; y: number; width: number; height: number;
}
interface ProcessPageQueueParams {
    tasks: PageTask[];
    signal: AbortSignal;
    onPageStart: (task: PageTask) => void;
    onPageSuccess: (task: PageTask, products: Partial<ProductData>[]) => void;
    onPageError: (task: PageTask, error: unknown) => void;
}

// --- Schemas for AI Responses ---
const segmentationSchema = {
    type: Type.OBJECT, properties: { products: { type: Type.ARRAY, description: "Bounding boxes for each product.", items: { type: Type.OBJECT, properties: { x: { type: Type.NUMBER }, y: { type: Type.NUMBER }, width: { type: Type.NUMBER }, height: { type: Type.NUMBER }, }, required: ["x", "y", "width", "height"], } } }
};
const productDataSchema = {
  type: Type.OBJECT, properties: { produto_nome: { type: Type.STRING }, modelo: { type: Type.STRING }, codigo: { type: Type.STRING }, categoria: { type: Type.STRING }, descricao: { type: Type.STRING }, especificacoes: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { key: { type: Type.STRING }, value: { type: Type.STRING }, }, required: ["key", "value"], } }, avisos: { type: Type.ARRAY, items: { type: Type.STRING, } } },
};

// --- AI Prompts ---
const SEGMENTATION_PROMPT = `Analyze the catalog page layout to identify the bounding boxes of EACH individual product. Return a JSON array of objects with 'x', 'y', 'width', 'height' in pixels. If no products are found, return an empty array. Focus on blocks representing a product, ignoring headers/footers.`;
const EXTRACTION_PROMPT = `This image is a focused crop of a SINGLE product. Extract its data strictly following the JSON schema. If information is not found, use null for strings or empty arrays for arrays. Do not invent data. Extract text in its original language.`;

// --- Helper Functions ---
const base64ToImage = (base64: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = base64;
});

const cropImage = (image: HTMLImageElement, box: BoundingBox, mimeType = 'image/jpeg'): string => {
    const canvas = document.createElement('canvas');
    canvas.width = box.width; canvas.height = box.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("Could not get canvas context for cropping.");
    ctx.drawImage(image, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
    return canvas.toDataURL(mimeType, 0.95);
};

const createHash = async (str: string): Promise<string> => {
    const buffer = new TextEncoder().encode(str);
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
};

const generateContentWithSignal = async (
    config: { model: string; contents: any; config: any; },
    signal: AbortSignal
) => {
    if (signal.aborted) throw new Error('AbortError');
    // NOTE: The underlying SDK doesn't directly support AbortSignal in all methods yet.
    // This check provides a basic layer of cancellation before the request is made.
    return ai.models.generateContent(config);
};


// --- Core AI Service Functions ---
const segmentPageForProducts = async (base64Image: string, signal: AbortSignal, mimeType = 'image/jpeg'): Promise<BoundingBox[]> => {
    try {
        const imagePart = { inlineData: { data: base64Image.split(',')[1], mimeType } };
        const response = await generateContentWithSignal({
            model: "gemini-2.5-flash", contents: [{ parts: [imagePart, { text: SEGMENTATION_PROMPT }] }],
            config: { responseMimeType: "application/json", responseSchema: segmentationSchema },
        }, signal);
        const text = response.text.replace(/^```json\s*|```\s*$/g, '').trim();
        const result = JSON.parse(text) as { products: BoundingBox[] };
        return result.products || [];
    } catch (error) {
        console.error("Error during page segmentation:", error);
        return []; // Return empty on error to allow fallback
    }
};

const extractDataFromSegment = async (base64Image: string, signal: AbortSignal, mimeType = 'image/jpeg'): Promise<Partial<ProductData>> => {
    try {
        const imagePart = { inlineData: { data: base64Image.split(',')[1], mimeType } };
        const response = await generateContentWithSignal({
            model: "gemini-2.5-flash", contents: [{ parts: [imagePart, { text: EXTRACTION_PROMPT }] }],
            config: { responseMimeType: "application/json", responseSchema: productDataSchema },
        }, signal);
        const text = response.text.replace(/^```json\s*|```\s*$/g, '').trim();
        return JSON.parse(text) as Partial<ProductData>;
    } catch (error) {
        console.error("Error extracting product data from segment:", error);
        let errorMessage = "An unknown error occurred during segment data extraction.";
        if (error instanceof Error) errorMessage = `Gemini API Error: ${error.message}`;
        throw new Error(errorMessage);
    }
};

const processSinglePage = async (base64Image: string, signal: AbortSignal, mimeType = 'image/jpeg'): Promise<Partial<ProductData>[]> => {
    if (signal.aborted) throw new Error('AbortError');
    
    const boundingBoxes = await segmentPageForProducts(base64Image, signal, mimeType);

    if (signal.aborted) throw new Error('AbortError');

    if (!boundingBoxes || boundingBoxes.length === 0) {
        const singleProductData = await extractDataFromSegment(base64Image, signal, mimeType);
        if (singleProductData.produto_nome || singleProductData.codigo) {
            const hash = await createHash(base64Image);
            singleProductData.imagens = [{ base64: base64Image, hash, page: 0, filename: '' }];
            return [singleProductData];
        }
        return [];
    }
    
    const allProductsOnPage: Partial<ProductData>[] = [];
    const originalImage = await base64ToImage(base64Image);

    for (const box of boundingBoxes) {
        if (signal.aborted) throw new Error('AbortError');
        try {
            const croppedBase64 = cropImage(originalImage, box, mimeType);
            const partialData = await extractDataFromSegment(croppedBase64, signal, mimeType);

            if (partialData.produto_nome || partialData.codigo) {
                const hash = await createHash(croppedBase64);
                partialData.imagens = [{ base64: croppedBase64, hash, page: 0, filename: '' }];
                allProductsOnPage.push(partialData);
            }
        } catch (error) {
            console.error("Failed to process a product segment:", error);
        }
    }
    
    return allProductsOnPage;
};


/**
 * Main orchestrator function for processing a queue of pages concurrently.
 */
export const processPageQueue = async (params: ProcessPageQueueParams): Promise<void> => {
    const { tasks, signal, onPageStart, onPageSuccess, onPageError } = params;
    const taskQueue = [...tasks];

    const worker = async () => {
        while (taskQueue.length > 0) {
            if (signal.aborted) return;
            const task = taskQueue.shift();
            if (!task) return;

            try {
                onPageStart(task);
                const imageInfos = await renderPdfPages(task.file, new Set([task.pageNumber]));
                if (signal.aborted) return;

                if (imageInfos.length > 0) {
                    const products = await processSinglePage(imageInfos[0].base64, signal);
                    if (signal.aborted) return;
                    onPageSuccess(task, products);
                } else {
                    onPageError(task, new Error("Failed to render page to image."));
                }
            } catch (error) {
                 if ((error as Error).name === 'AbortError') {
                    // Don't treat cancellation as a per-page error
                    console.log(`Worker stopped due to cancellation.`);
                    break; 
                }
                onPageError(task, error);
            }
        }
    };

    const workers = Array(CONCURRENT_WORKERS).fill(null).map(worker);
    await Promise.all(workers);

    if (signal.aborted) {
        throw new Error('AbortError');
    }
};
