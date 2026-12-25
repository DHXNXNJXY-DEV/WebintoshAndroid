import React from 'react';
import { OnlyOfficeApp, OfficeAppProps } from './office/OnlyOfficeApp';

export const WordApp: React.FC<OfficeAppProps> = (props) => (
  <OnlyOfficeApp
    {...props}
    appId="word"
    docType="word"
    appLabel="Microsoft Word"
    accentClass="bg-[#185abd]"
    accentHoverClass="hover:bg-[#144c9e]"
    accentBorderClass="border-[#185abd]"
    accentSpinnerClass="border-t-[#185abd]"
    accept=".docx,.doc,.odt,.rtf,.txt,.md,.html,.htm,.docm,.dotx"
    filterLabel="Word Documents (.docx, .doc, .odt, .rtf, .txt)"
    fileFilter={(f) =>
      f.kind === 'text' || /\.(docx?|odt|rtf|txt|md|markdown|html?)$/i.test(f.name)
    }
  />
);
