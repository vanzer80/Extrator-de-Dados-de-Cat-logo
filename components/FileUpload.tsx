import React, { useCallback, useState } from 'react';
import { UploadCloudIcon, FileIcon, XIcon } from './icons';
import { useTranslation } from '../hooks/useTranslation';

interface FileUploadProps {
  onFilesChange: (files: File[]) => void;
}

const FileUpload: React.FC<FileUploadProps> = ({ onFilesChange }) => {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const { t } = useTranslation();

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      const newFiles = Array.from(event.target.files);
      setSelectedFiles(newFiles);
      onFilesChange(newFiles);
    }
  };

  const handleDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      const newFiles = Array.from(event.dataTransfer.files).filter((file: File) => file.type === 'application/pdf');
       setSelectedFiles(newFiles);
      onFilesChange(newFiles);
    }
  }, [onFilesChange]);

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const removeFile = (index: number) => {
    const newFiles = [...selectedFiles];
    newFiles.splice(index, 1);
    setSelectedFiles(newFiles);
    onFilesChange(newFiles);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInputRef.current?.click();
    }
  };


  return (
    <div className="bg-gray-800/50 rounded-lg p-6 border-2 border-dashed border-gray-600 hover:border-sky-500 focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/50 transition-all">
      <div 
        className="flex flex-col items-center justify-center text-center cursor-pointer"
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={handleKeyDown}
        role="button"
        tabIndex={0}
        aria-label={t('uploadTitle')}
      >
        <UploadCloudIcon />
        <p className="mt-2 font-semibold text-gray-300">
          <span className="text-sky-400">
            {t('uploadTitle')}
          </span> {t('uploadSubtitle')}
        </p>
        <p className="text-xs text-gray-500">{t('uploadNote')}</p>
        <input
          ref={fileInputRef}
          id="file-upload"
          type="file"
          multiple
          accept=".pdf"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>
      {selectedFiles.length > 0 && (
        <div className="mt-4 space-y-2">
          <h3 className="font-semibold text-sm">{t('selectedFiles')}</h3>
          {selectedFiles.map((file, index) => (
            <div key={index} className="flex items-center justify-between bg-gray-700/50 p-2 rounded-md">
              <div className="flex items-center space-x-2 overflow-hidden">
                <FileIcon />
                <span className="text-sm truncate">{file.name}</span>
                <span className="text-xs text-gray-400 flex-shrink-0">({(file.size / 1024 / 1024).toFixed(2)} MB)</span>
              </div>
              <button onClick={() => removeFile(index)} className="p-1 text-gray-400 hover:text-red-400 rounded-full" aria-label={t('removeFile', {fileName: file.name})}>
                <XIcon />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default FileUpload;