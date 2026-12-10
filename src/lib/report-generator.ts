// src/lib/report-generator.ts
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { Chart, registerables } from "chart.js";

Chart.register(...registerables);

export async function gerarRelatorioPDF(
  nomeEmpresa: string,
  controles: any[],
  evidencias: any[]
) {
  const doc = new jsPDF("p", "mm", "a4");
  const dataRelatorio = new Date().toLocaleDateString("pt-BR");

  // 1. CÁLCULOS EXECUTIVOS
  const total = controles.length;
  const conforme = controles.filter(c => {
    const diff = (new Date(c.proximaRevisao).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24);
    return diff > 7;
  }).length;
  const vencidos = controles.filter(c => new Date(c.proximaRevisao) < new Date()).length;
  const aderencia = total > 0 ? ((conforme / total) * 100).toFixed(1) : "0";

  // 2. HEADER PERSONALIZADO (BRANDING)
  doc.setFillColor(30, 41, 59); // Slate 900
  doc.rect(0, 0, 210, 40, "F");
  
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(22);
  doc.setFont("helvetica", "bold");
  doc.text(nomeEmpresa.toUpperCase(), 15, 20);
  
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("RELATÓRIO EXECUTIVO DE ADERÊNCIA AO COMPLIANCE", 15, 30);
  doc.text(`Gerado em: ${dataRelatorio}`, 160, 30);

  // 3. SUMÁRIO EXECUTIVO (KPIs)
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(14);
  doc.text("Sumário de Conformidade", 15, 55);

  autoTable(doc, {
    startY: 60,
    head: [["Métrica", "Quantidade", "Percentual"]],
    body: [
      ["Controles em Conformidade", conforme, `${aderencia}%`],
      ["Controles Vencidos/Críticos", vencidos, `${((vencidos/total)*100).toFixed(1)}%`],
      ["Total de Itens Monitorados", total, "100%"],
    ],
    theme: "striped",
    headStyles: { fillColor: [79, 70, 229] } // Indigo 600
  });

  // 4. GRÁFICO DE ADERÊNCIA (Canvas Oculto)
  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 400;
  canvas.style.display = "none";
  document.body.appendChild(canvas);

  const chart = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: ["Conforme", "Vencido/Crítico"],
      datasets: [{
        data: [conforme, total - conforme],
        backgroundColor: ["#10b981", "#f43f5e"],
        borderWidth: 0
      }]
    },
    options: {
      animation: false,
      plugins: { legend: { display: true } }
    }
  });

  // Aguarda a renderização do chart e insere no PDF
  await new Promise(resolve => setTimeout(resolve, 500));
  const chartImage = canvas.toDataURL("image/png");
  doc.addImage(chartImage, "PNG", 130, 55, 60, 60);
  document.body.removeChild(canvas);

  // 5. TABELA DETALHADA (REQUISITOS + EVIDÊNCIAS)
  doc.text("Detalhamento de Requisitos e Evidências", 15, 125);

  const tableData = controles.map(c => {
    // Busca as evidências associadas a este controle
    const evs = evidencias
      .filter(e => (e.controleId === c.id || e.controle?.id === c.id) && e.status === "ATIVA")
      .map(e => `${e.nomeArquivo} (${new Date(e.dataUpload).toLocaleDateString('pt-BR')})`)
      .join("\n") || "Nenhuma evidência vinculada";

    // Pega os códigos dos requisitos
    const reqs = c.ControleRequisito?.map((cr: any) => cr.requisito.codigo).join(", ") || "N/A";

    return [
      c.nome,
      reqs,
      new Date(c.proximaRevisao).toLocaleDateString('pt-BR'),
      evs
    ];
  });

  autoTable(doc, {
    startY: 132,
    head: [["Controle", "Requisito(s)", "Próx. Revisão", "Evidências Recentes"]],
    body: tableData,
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: [30, 41, 59] },
    columnStyles: {
      3: { cellWidth: 60 } // Coluna de evidências mais larga
    }
  });

  // 6. RODAPÉ
  const pageCount = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`Sistema GRC - ${nomeEmpresa} - Página ${i} de ${pageCount}`, 105, 290, { align: "center" });
  }

  doc.save(`Relatorio_Compliance_${nomeEmpresa.replace(/\s/g, "_")}.pdf`);
}