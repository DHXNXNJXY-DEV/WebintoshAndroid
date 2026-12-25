import React from 'react';
import { OnlyOfficeApp, OfficeAppProps } from './office/OnlyOfficeApp';

export const ExcelApp: React.FC<OfficeAppProps> = (props) => (
  <OnlyOfficeApp
    {...props}
    appId="excel"
    docType="cell"
    appLabel="Microsoft Excel"
    accentClass="bg-[#107c41]"
    accentHoverClass="hover:bg-[#0d6535]"
    accentBorderClass="border-[#107c41]"
    accentSpinnerClass="border-t-[#107c41]"
    accept=".xlsx,.xls,.ods,.csv,.tsv,.xlsm,.xltx,.xlsb"
    filterLabel="Excel Workbooks (.xlsx, .xls, .ods, .csv)"
    fileFilter={(f) => /\.(xlsx?|ods|csv|tsv|xlsm|xltx|xlsb)$/i.test(f.name)}
  />
);
