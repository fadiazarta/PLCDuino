import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ProjectProvider } from "@/store/ProjectContext";
import WelcomePage from "@/pages/WelcomePage";
import EditorPage from "@/pages/EditorPage";
import { Toaster } from "sonner";

function App() {
  return (
    <ProjectProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<WelcomePage />} />
          <Route path="/editor/:projectId" element={<EditorPage />} />
        </Routes>
      </BrowserRouter>
      <Toaster position="bottom-right" />
    </ProjectProvider>
  );
}

export default App;
