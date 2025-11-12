import React, { useState, useCallback } from 'react';
import { ProductData } from './types';
import { extractDataFromPdfs } from './services/geminiService';
import FileUpload from './components/FileUpload';
import ProcessingView from './components/ProcessingView';
import ExportControls from './components/ExportControls';
import HelpModal from './components/HelpModal';
import LanguageSwitcher from './components/LanguageSwitcher';
import { GithubIcon } from './components/icons';
import { useTranslation } from './hooks/useTranslation';

const App: React.FC = () => {
  const [files, setFiles] = useState<File[]>([]);
  const [extractedData, setExtractedData] = useState<ProductData[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [processingState, setProcessingState] = useState<'idle' | 'processing' | 'done' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isHelpVisible, setIsHelpVisible] = useState(false);
  const { t } = useTranslation();

  const handleFilesChange = (selectedFiles: File[]) => {
    setFiles(selectedFiles);
    setExtractedData([]);
    setLogs([]);
    setProcessingState('idle');
    setError(null);
  };

  const processFiles = useCallback(async () => {
    if (files.length === 0) {
      setError("Please select at least one PDF file.");
      return;
    }

    setProcessingState('processing');
    setLogs([`Processing started using Google Gemini...`]);
    setExtractedData([]);
    setError(null);

    const logUpdater = (message: string) => {
      setLogs(prev => [...prev, message]);
    };

    const dataUpdater = (data: ProductData[]) => {
      setExtractedData(prev => [...prev, ...data]);
    };

    try {
      await extractDataFromPdfs(files, logUpdater, dataUpdater);
      setProcessingState('done');
      logUpdater('🎉 All files processed successfully!');
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An unknown error occurred.';
      setError(errorMessage);
      setProcessingState('error');
      logUpdater(`❌ Error: ${errorMessage}`);
    }
  }, [files]);

  const isProcessingDisabled = files.length === 0 || processingState === 'processing';

  return (
    <div className="min-h-screen bg-gray-900 text-gray-200 font-sans">
      <div className="container mx-auto p-4 md:p-8">
        <header className="flex justify-between items-center mb-6 pb-4 border-b border-gray-700">
          <div>
            <h1 className="text-3xl md:text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-sky-400 to-indigo-500">
              {t('appTitle')}
            </h1>
            <p className="text-gray-400 mt-1">{t('appSubtitle')}</p>
          </div>
          <div className="flex items-center space-x-4">
             <LanguageSwitcher />
             <button
              onClick={() => setIsHelpVisible(true)}
              className="text-gray-400 hover:text-sky-400 transition-colors"
              aria-label={t('help')}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
            </button>
            <a href="https://github.com/google/ai-studio-apps/tree/main/recipes/catalog-data-extractor" target="_blank" rel="noopener noreferrer" className="text-gray-400 hover:text-sky-400 transition-colors" aria-label={t('github')}>
              <GithubIcon />
            </a>
          </div>
        </header>

        <main className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="space-y-6">
            <FileUpload onFilesChange={handleFilesChange} />

            <div className="bg-gray-800/50 rounded-lg p-4 space-y-4">
              <button
                onClick={processFiles}
                disabled={isProcessingDisabled}
                className="w-full bg-sky-600 hover:bg-sky-700 disabled:bg-gray-600 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-lg transition-all duration-300 transform hover:scale-105 flex items-center justify-center"
              >
                {processingState === 'processing' ? (
                  <>
                    <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    {t('processing')}
                  </>
                ) : (
                  t('extractData')
                )}
              </button>
            </div>
            {extractedData.length > 0 && processingState === 'done' && (
              <ExportControls data={extractedData} />
            )}
            {error && (
              <div className="bg-red-900/50 border border-red-700 text-red-300 px-4 py-3 rounded-lg" role="alert">
                <strong className="font-bold">{t('errorTitle')} </strong>
                <span className="block sm:inline">{error}</span>
              </div>
            )}
          </div>

          <ProcessingView logs={logs} extractedData={extractedData} processingState={processingState} error={error} />
        </main>
      </div>
      <HelpModal isVisible={isHelpVisible} onClose={() => setIsHelpVisible(false)} />
    </div>
  );
};

export default App;