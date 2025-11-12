import React, { useState, useCallback } from 'react';
import FileUpload from './components/FileUpload';
import PageSelection from './components/PageSelection';
import ProcessingView from './components/ProcessingView';
import ExportControls from './components/ExportControls';
import HelpModal from './components/HelpModal';
import ApiKeyModal from './components/ApiKeyModal';
import LanguageSwitcher from './components/LanguageSwitcher';
import { GithubIcon, SettingsIcon } from './components/icons';
import { ProductData, ImageInfo } from './types';
import { renderPdfPages } from './utils/pageParser';
import { extractProductDataFromImage } from './services/geminiService';
import { useTranslation } from './hooks/useTranslation';

function App() {
  const [pdfFiles, setPdfFiles] = useState<File[]>([]);
  const [selectedPages, setSelectedPages] = useState<Map<string, Set<number>>>(new Map());
  const [processingState, setProcessingState] = useState<'idle' | 'processing' | 'done' | 'error'>('idle');
  const [extractedData, setExtractedData] = useState<ProductData[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  
  const [isHelpVisible, setHelpVisible] = useState(false);
  const [isApiKeyModalVisible, setApiKeyModalVisible] = useState(false);
  const { t } = useTranslation();


  const addLog = (message: string) => {
    setLogs(prev => [...prev, `${new Date().toLocaleTimeString()}: ${message}`]);
  };

  const handleFilesSelected = (files: File[]) => {
    setPdfFiles(files);
    // Reset selections if files change
    // FIX: Explicitly type the new Map to avoid potential type inference issues.
    setSelectedPages(new Map<string, Set<number>>());
    handleReset();
  };

  const handlePageSelectionChange = (fileName: string, pageNumber: number, isSelected: boolean) => {
    setSelectedPages(prev => {
      const newMap = new Map(prev);
      // FIX: Create a new Set from the existing pages to avoid state mutation.
      // `new Set()` with an iterable argument creates a copy. `|| []` handles case where no set exists for the file.
      // This also fixes the type error by ensuring `pages` is always `Set<number>`.
      const pages = new Set(newMap.get(fileName) || []);
      if (isSelected) {
        pages.add(pageNumber);
      } else {
        pages.delete(pageNumber);
      }
      newMap.set(fileName, pages);
      return newMap;
    });
  };
  
  const handleSelectAllPages = (fileName: string, pageCount: number) => {
      setSelectedPages(prev => {
          const newMap = new Map(prev);
          const pages = new Set<number>();
          for(let i = 1; i <= pageCount; i++) {
              pages.add(i);
          }
          newMap.set(fileName, pages);
          return newMap;
      });
  }
  
  const handleDeselectAllPages = (fileName: string) => {
      setSelectedPages(prev => {
          const newMap = new Map(prev);
          // FIX: Explicitly type the new Set to Set<number> to match the state's type.
          newMap.set(fileName, new Set<number>());
          return newMap;
      })
  }

  const handleStartProcessing = useCallback(async () => {
    handleReset();
    setProcessingState('processing');
    addLog(t('logStartProcessing'));
    
    let totalSelectedPages = 0;
    selectedPages.forEach(pages => totalSelectedPages += pages.size);
    if(totalSelectedPages === 0) {
        addLog(t('logNoPagesSelected'));
        setError(t('errorNoPagesSelected'));
        setProcessingState('error');
        return;
    }

    addLog(t('logTotalPagesToProcess', { count: totalSelectedPages }));

    try {
      for (const file of pdfFiles) {
        const pagesToRender = selectedPages.get(file.name);
        if (!pagesToRender || pagesToRender.size === 0) continue;

        addLog(t('logProcessingFile', { fileName: file.name, count: pagesToRender.size }));
        const imageInfos: ImageInfo[] = await renderPdfPages(file, pagesToRender);
        addLog(t('logPagesRendered', { count: imageInfos.length, fileName: file.name }));

        for (const imageInfo of imageInfos) {
          try {
            addLog(t('logExtractingData', { page: imageInfo.page, fileName: file.name }));
            const partialData = await extractProductDataFromImage(imageInfo.base64);
            
            const newData: ProductData = {
              ...{ // Defaults for missing data
                produto_nome: null, modelo: null, codigo: null,
                categoria: null, descricao: null, especificacoes: [], avisos: []
              },
              ...partialData,
              imagens: [imageInfo],
              origem: {
                source_pdf: file.name,
                page: imageInfo.page,
              },
            };

            setExtractedData(prev => [...prev, newData]);
            addLog(t('logExtractionSuccess', { page: imageInfo.page, fileName: file.name }));
          } catch (e) {
             const errorMessage = e instanceof Error ? e.message : String(e);
             addLog(t('logExtractionError', { page: imageInfo.page, fileName: file.name, error: errorMessage }));
             setError(t('errorPageProcessing', { page: imageInfo.page, fileName: file.name, error: errorMessage }));
             // Continue to next page
          }
        }
      }
      addLog(t('logProcessingFinished'));
      setProcessingState('done');
    } catch (e) {
      const errorMessage = e instanceof Error ? e.message : String(e);
      addLog(t('logProcessingFatalError', { error: errorMessage }));
      setError(errorMessage);
      setProcessingState('error');
    }
  }, [pdfFiles, selectedPages, t]);

  const handleReset = () => {
    setProcessingState('idle');
    setExtractedData([]);
    setLogs([]);
    setError(null);
  };
  
  const canProcess = pdfFiles.length > 0 && Array.from(selectedPages.values()).some(s => s.size > 0) && processingState !== 'processing';

  return (
    <>
      <HelpModal isVisible={isHelpVisible} onClose={() => setHelpVisible(false)} />
      <ApiKeyModal isVisible={isApiKeyModalVisible} onClose={() => setApiKeyModalVisible(false)} />

      <div className="min-h-screen bg-gray-900 text-white font-sans">
        <header className="p-4 flex justify-between items-center border-b border-gray-700/50">
            <h1 className="text-xl font-bold text-gray-200">{t('appTitle')}</h1>
            <div className="flex items-center space-x-4">
                <LanguageSwitcher />
                <button onClick={() => setApiKeyModalVisible(true)} className="text-gray-400 hover:text-sky-400 transition-colors" title={t('settingsTooltip')}>
                    <SettingsIcon />
                </button>
                <a href="https://github.com/google-gemini-v2/catalog-data-extractor" target="_blank" rel="noopener noreferrer" className="text-gray-400 hover:text-white transition-colors" title="GitHub">
                    <GithubIcon />
                </a>
                <button onClick={() => setHelpVisible(true)} className="bg-sky-600 hover:bg-sky-500 text-white px-3 py-1.5 rounded-md text-sm font-semibold transition-colors">
                    {t('helpButton')}
                </button>
            </div>
        </header>

        <main className="p-4 lg:p-6 grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-6">
          {/* Left Column */}
          <div className="flex flex-col space-y-4">
            <FileUpload onFilesSelected={handleFilesSelected} disabled={processingState === 'processing'} />
            <PageSelection 
              files={pdfFiles} 
              selectedPages={selectedPages} 
              onPageSelectionChange={handlePageSelectionChange}
              onSelectAll={handleSelectAllPages}
              onDeselectAll={handleDeselectAllPages}
              disabled={processingState === 'processing'}
            />
            
            <div className="flex-grow"></div>
            
            {processingState !== 'processing' && (
                <button
                onClick={handleStartProcessing}
                disabled={!canProcess}
                className="w-full bg-green-600 text-white font-bold py-3 rounded-lg hover:bg-green-500 disabled:bg-gray-600 disabled:cursor-not-allowed transition-colors"
                >
                {t('processButton')}
                </button>
            )}

            {extractedData.length > 0 && processingState !== 'processing' && (
              <ExportControls data={extractedData} />
            )}
          </div>

          {/* Right Column */}
          <div className="h-full">
            <ProcessingView 
                logs={logs}
                extractedData={extractedData}
                processingState={processingState}
                error={error}
            />
          </div>
        </main>
      </div>
    </>
  );
}

export default App;
