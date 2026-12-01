"use client";

import React from "react";
import AuthProvider from "./AuthProvider";
import UIProvider from "./UIProvider";

type Props = { children: React.ReactNode };

export default function Providers({ children }: Props) {
  return (
    <AuthProvider>
      <UIProvider>{children}</UIProvider>
    </AuthProvider>
  );
}
