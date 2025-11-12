import React from 'react';
import { XIcon } from './icons';
import { useTranslation } from '../hooks/useTranslation';

interface ApiKeyModalProps {
  isVisible: boolean;
  onClose: () => void;
}

const ApiKeyModal: React.FC<ApiKeyModalProps> = ({ isVisible, onClose }) => {
  const { t } = useTranslation();
  if (!isVisible) return null;

  return (
    <div 
      className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 animate-fade-in-fast"
      onClick={onClose}
    >
      <div 
        className="bg-gray-800 rounded-lg shadow-2xl p-6 w-full max-w-lg relative border border-gray-700"
        onClick={e => e.stopPropagation()}
      >
        <button onClick={onClose} className="absolute top-4 right-4 text-gray-400 hover:text-white">
          <XIcon />
        </button>

        <h2 className="text-2xl font-bold text-sky-400 mb-4">{t('apiKeyModalTitle')}</h2>
        
        <div className="space-y-4 text-gray-300">
          <p>{t('apiKeyModalBody1')}</p>
          <p>{t('apiKeyModalBody2')}</p>
          <pre className="bg-gray-900/80 p-3 rounded-md text-xs overflow-x-auto">
            <code>
              API_KEY="SUA_CHAVE_API_AQUI"
            </code>
          </pre>
          <p className="text-sm">{t('apiKeyModalBody3')}</p>
          <p className="text-xs text-gray-400 border-t border-gray-700 pt-3">
            {t('apiKeyModalFooter')}
          </p>
        </div>
      </div>
    </div>
  );
};

export default ApiKeyModal;
