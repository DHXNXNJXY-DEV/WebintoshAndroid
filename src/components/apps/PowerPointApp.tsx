import React from 'react';
import { OnlyOfficeApp, OfficeAppProps } from './office/OnlyOfficeApp';

export const PowerPointApp: React.FC<OfficeAppProps> = (props) => (
  <OnlyOfficeApp
    {...props}
    appId="powerpoint"
    docType="slide"
    appLabel="Microsoft PowerPoint"
    accentClass="bg-[#c43e1c]"
    accentHoverClass="hover:bg-[#a63417]"
    accentBorderClass="border-[#c43e1c]"
    accentSpinnerClass="border-t-[#c43e1c]"
    accept=".pptx,.ppt,.odp,.ppsx,.pptm,.potx"
    filterLabel="PowerPoint Presentations (.pptx, .ppt, .odp)"
    fileFilter={(f) => /\.(pptx?|odp|ppsx|pptm|potx)$/i.test(f.name)}
  />
);
