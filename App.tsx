import React, { useState, useCallback, useRef } from 'react';
import FileUpload from './components/FileUpload';
import PageSelection from './components/PageSelection';
import ProcessingView from './components/ProcessingView';
import ExportControls from './components/ExportControls';
import HelpModal from './components/HelpModal';
import ApiKeyModal from './components/ApiKeyModal';
import LanguageSwitcher from './components/LanguageSwitcher';
import { GithubIcon, SettingsIcon } from './components/icons';
import { ProductData, PageTask } from './types';
import { processPageQueue } from './services/geminiService';
import { useTranslation } from './hooks/useTranslation';

function App() {
  const [pdfFiles, setPdfFiles] = useState<File[]>([]);
  const [selectedPages, setSelectedPages] = useState<Map<string, Set<number>>>(new Map());
  const [processingState, setProcessingState] = useState<'idle' | 'processing' | 'done' | 'error' | 'cancelling'>('idle');
  const [extractedData, setExtractedData] = useState<ProductData[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState({ processed: 0, total: 0 });

  const [isHelpVisible, setHelpVisible] = useState(false);
  const [isApiKeyModalVisible, setApiKeyModalVisible] = useState(false);
  const { t } = useTranslation();

  const abortControllerRef = useRef<AbortController | null>(null);

  const addLog = useCallback((message: string) => {
    setLogs(prev => [...prev, `${new Date().toLocaleTimeString()}: ${message}`]);
  }, []);

  const handleFilesSelected = (files: File[]) => {
    setPdfFiles(files);
    setSelectedPages(new Map<string, Set<number>>());
    handleReset();
  };

  const handlePageSelectionChange = (fileName: string, pageNumber: number, isSelected: boolean) => {
    setSelectedPages(prev => {
      const newMap = new Map(prev);
      // FIX: handle case where newMap.get(fileName) is undefined
      const pages = new Set<number>(newMap.get(fileName) || []);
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
          newMap.set(fileName, new Set<number>());
          return newMap;
      })
  }

  const handleStartProcessing = useCallback(async () => {
    handleReset();
    setProcessingState('processing');
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;

    addLog(t('logStartProcessing'));
    
    const tasks: PageTask[] = [];
    pdfFiles.forEach(file => {
        const pagesToProcess = selectedPages.get(file.name);
        if (pagesToProcess) {
            pagesToProcess.forEach(pageNumber => {
                tasks.push({ file, pageNumber });
            });
        }
    });

    if (tasks.length === 0) {
        addLog(t('logNoPagesSelected'));
        setError(t('errorNoPagesSelected'));
        setProcessingState('error');
        return;
    }

    setProgress({ processed: 0, total: tasks.length });
    addLog(t('logTotalPagesToProcess', { count: tasks.length }));

    try {
        await processPageQueue({
            tasks,
            signal,
            onPageStart: (task) => {
                addLog(t('logExtractingData', { page: task.pageNumber, fileName: task.file.name }));
            },
            onPageSuccess: (task, products) => {
                const newProducts: ProductData[] = products.map(partialData => ({
                    ...{ 
                        produto_nome: null, modelo: null, codigo: null,
                        categoria: null, descricao: null, especificacoes: [], avisos: []
                    },
                    ...partialData,
                    imagens: partialData.imagens || [],
                    origem: {
                        source_pdf: task.file.name,
                        page: task.pageNumber,
                    },
                }));
                setExtractedData(prev => [...prev, ...newProducts]);
                setProgress(prev => ({ ...prev, processed: prev.processed + 1 }));
                addLog(t('logExtractionSuccess', { count: newProducts.length, page: task.pageNumber, fileName: task.file.name }));
            },
            onPageError: (task, error) => {
                const errorMessage = error instanceof Error ? error.message : String(error);
                addLog(t('logExtractionError', { page: task.pageNumber, fileName: task.file.name, error: errorMessage }));
                setProgress(prev => ({ ...prev, processed: prev.processed + 1 }));
            }
        });

      if (signal.aborted) {
        addLog(t('logProcessingCancelled'));
        setProcessingState('idle');
      } else {
        addLog(t('logProcessingFinished'));
        setProcessingState('done');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        const errorMessage = e instanceof Error ? e.message : String(e);
        addLog(t('logProcessingFatalError', { error: errorMessage }));
        setError(errorMessage);
        setProcessingState('error');
      }
    } finally {
      abortControllerRef.current = null;
    }
  }, [pdfFiles, selectedPages, t, addLog]);

  const handleCancelProcessing = () => {
    if (abortControllerRef.current) {
        setProcessingState('cancelling');
        abortControllerRef.current.abort();
        addLog(t('logCancelling'));
    }
  };

  const handleReset = () => {
    setProcessingState('idle');
    setExtractedData([]);
    setLogs([]);
    setError(null);
    setProgress({ processed: 0, total: 0 });
  };
  
  const canProcess = pdfFiles.length > 0 && Array.from(selectedPages.values()).some(s => s.size > 0) && processingState !== 'processing' && processingState !== 'cancelling';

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
            
            {processingState === 'processing' || processingState === 'cancelling' ? (
                <div className="w-full">
                    <div className="flex justify-between mb-1">
                        <span className="text-sm font-medium text-gray-300">
                            {processingState === 'cancelling' ? t('cancelling') : t('processing')}
                        </span>
                        <span className="text-sm font-medium text-gray-400">{progress.processed} / {progress.total}</span>
                    </div>
                    <div className="w-full bg-gray-700 rounded-full h-2.5">
                        <div className="bg-sky-500 h-2.5 rounded-full transition-all duration-300" style={{width: `${(progress.processed / progress.total) * 100}%`}}></div>
                    </div>
                    <button
                        onClick={handleCancelProcessing}
                        disabled={processingState === 'cancelling'}
                        className="mt-4 w-full bg-red-600 text-white font-bold py-3 rounded-lg hover:bg-red-500 disabled:bg-gray-600 disabled:cursor-not-allowed transition-colors"
                        >
                        {processingState === 'cancelling' ? t('cancelling') : t('cancelButton')}
                    </button>
                </div>
            ) : (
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

          <div className="h-full">
            <ProcessingView 
                logs={logs}
                extractedData={extractedData}
                processingState={processingState}
                error={error}
                progress={progress}
            />
          </div>
        </main>
      </div>
    </>
  );
}

export default App;