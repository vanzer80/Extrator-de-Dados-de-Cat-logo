import { GoogleGenAI, Type } from "@google/genai";
import { ProductData } from "../types";

// This check is important to prevent crashes in environments where process is not defined.
const apiKey = process.env.API_KEY;
if (!apiKey) {
  // Fix: Add a descriptive error message if the API key is missing.
  throw new Error("API_KEY environment variable not set. Please create a .env.local file and add your API key.");
}

// Fix: Initialize GoogleGenAI with a named apiKey parameter as per the guidelines.
const ai = new GoogleGenAI({ apiKey });

// Define the JSON schema for the expected response from the Gemini API.
const productDataSchema = {
  type: Type.OBJECT,
  properties: {
    produto_nome: { type: Type.STRING, description: "Nome principal do produto." },
    modelo: { type: Type.STRING, description: "Código do modelo do produto." },
    codigo: { type: Type.STRING, description: "Código de referência ou SKU do produto." },
    categoria: { type: Type.STRING, description: "Categoria a qual o produto pertence." },
    descricao: { type: Type.STRING, description: "Descrição de marketing ou funcional do produto." },
    especificacoes: {
      type: Type.ARRAY,
      description: "Lista de especificações técnicas do produto.",
      items: {
        type: Type.OBJECT,
        properties: {
          key: { type: Type.STRING, description: "Nome da especificação (ex: 'Tensão')." },
          value: { type: Type.STRING, description: "Valor da especificação (ex: '220V')." },
        },
        required: ["key", "value"],
      },
    },
    avisos: {
        type: Type.ARRAY,
        description: "Lista de avisos, observações importantes ou notas de rodapé sobre o produto.",
        items: {
            type: Type.STRING,
        }
    }
  },
};

const PROMPT = `
Você é um especialista em extração de dados de catálogos de produtos. Sua tarefa é analisar a imagem de uma página de catálogo e extrair as informações do produto em destaque.
Se houver múltiplos produtos na página, foque no produto que parece ser o principal ou que ocupa mais espaço.
Se a imagem contiver apenas tabelas de especificações sem um produto em destaque, extraia os dados da primeira linha da tabela como se fosse um produto.
Siga estritamente o schema JSON fornecido. Se alguma informação não for encontrada, retorne null para os campos de string ou um array vazio para os campos de array.
Não invente dados. Extraia apenas o que estiver visível na imagem.
Extraia os dados no idioma original em que eles se encontram na imagem (português, inglês, etc.).
`;

export const extractProductDataFromImage = async (
  base64Image: string,
  mimeType: string = 'image/jpeg'
): Promise<Partial<ProductData>> => {
  try {
    const imagePart = {
      inlineData: {
        data: base64Image.split(',')[1], // remove the data:image/... part
        mimeType: mimeType,
      },
    };

    // Fix: Use ai.models.generateContent with the correct parameters, including a model that can handle multimodal input.
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash", // Using a model capable of understanding images
      contents: [{ parts: [imagePart, { text: PROMPT }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: productDataSchema,
      },
    });

    // Fix: Access the response text directly via the .text property as per guidelines.
    const text = response.text;
    
    // Sometimes the response might be wrapped in markdown json ```json ... ```
    const sanitizedText = text.replace(/^```json\s*|```\s*$/g, '').trim();

    const extractedJson = JSON.parse(sanitizedText) as Partial<ProductData>;
    return extractedJson;
  } catch (error) {
    console.error("Error extracting product data from Gemini:", error);
    // Construct a meaningful error message
    let errorMessage = "An unknown error occurred during data extraction.";
    if (error instanceof Error) {
        errorMessage = `Gemini API Error: ${error.message}`;
    }
    throw new Error(errorMessage);
  }
};
