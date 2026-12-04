import React from "react";
import { toast } from "react-toastify";
import { ButtonNegative } from "@/components/ui/ButtonNegative";
import { HorarioDocenteCompleto } from "@/components/Horarios/HorarioDocenteCompleto";
import { useHorarioAsignadoDocente } from "@/hooks/useHorarioAsignadoDocente";
import { Button } from "@/components/ui/Button";
import { useHourSessions } from "@/hooks/useHourSessions";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Tabla } from "@/components/ui/Tabla";
import { DIAS } from "@/constants/dias";

const describirHorario = (horario) => {
  const bloquesPorDia = new Map(
    [...DIAS, "DOMINGO"].map((dia) => [dia, []]),
  );

  for (const { dia, hora_ini, hora_fin } of horario) {
    const diaNormalizado = dia.toLocaleUpperCase("es-PE");
    if (!bloquesPorDia.has(diaNormalizado)) {
      bloquesPorDia.set(diaNormalizado, []);
    }
    bloquesPorDia.get(diaNormalizado).push({ hora_ini, hora_fin });
  }

  return [...bloquesPorDia]
    .filter(([, bloques]) => bloques.length > 0)
    .map(([dia, bloques]) => ({
      dia: dia.charAt(0) + dia.slice(1).toLocaleLowerCase("es-PE"),
      horas:
        bloques
          .sort(
            (a, b) =>
              a.hora_ini.localeCompare(b.hora_ini) ||
              a.hora_fin.localeCompare(b.hora_fin),
          )
          .map(({ hora_ini, hora_fin }) => `de ${hora_ini} a ${hora_fin}`)
          .join(", ") + " horas",
    }));
};

const esEnlaceValido = (url) => {
  if (!url) return false;

  try {
    const enlace = new URL(url);
    return enlace.protocol === "http:" || enlace.protocol === "https:";
  } catch {
    return false;
  }
};

export const HorarioCompleto = ({
  setMostrarHorarioCompleto,
  docente,
  soloLectura = false,
  mostrarEnlacesClases = false,
}) => {
  const { horario, loading, desasignarClaseMutation, refetch } =
    useHorarioAsignadoDocente({ idDocente: docente?.id });
  const [estadoEliminar, setEstadoEliminar] = React.useState(false);
  const [claseAEliminar, setClaseAEliminar] = React.useState(null);
  const { horasIni, horasFin } = useHourSessions();
  const horarioDescrito = describirHorario(horario ?? []);

  const copiarHorario = async () => {
    const texto = horarioDescrito
      .map(({ dia, horas }) => `• ${dia}: ${horas}`)
      .join("\n");

    try {
      await navigator.clipboard.writeText(texto);
      toast.success("Horario copiado");
    } catch {
      toast.error("No se pudo copiar. Puedes seleccionar el texto y copiarlo manualmente.");
    }
  };
  const clasesConEnlaces = React.useMemo(() => {
    const clases = new Map();

    (horario || []).forEach((item) => {
      const key = item.id || `${item.clase}-${item.area}`;
      if (!clases.has(key)) {
        clases.set(key, {
          clase: item.clase || "-",
          area: item.area || "-",
          urlMeet: item.urlMeet || "",
          urlClassroom: item.urlClassroom || "",
        });
      }
    });

    return Array.from(clases.values());
  }, [horario]);

  const renderLink = (url, label) => {
    const enlace = url?.trim();

    if (!enlace) {
      return <span className="text-gray-500">Sin enlace</span>;
    }

    if (!esEnlaceValido(enlace)) {
      return <span className="font-semibold text-red-600">Enlace invalido</span>;
    }

    return (
      <a
        href={enlace}
        target="_blank"
        rel="noreferrer"
        className="text-blue-600 underline hover:text-blue-800 break-all"
      >
        {label}
      </a>
    );
  };

  const handleClaseSeleccionada = (clase) => {
    if (!estadoEliminar || !clase) return;
    setClaseAEliminar(clase);
  };

  const handleConfirmarEliminarClase = async () => {
    if (!claseAEliminar) return;
    try {
      await desasignarClaseMutation({
        teacherId: claseAEliminar?.idDocente,
        classId: claseAEliminar?.idClase,
      });
      refetch();
      setClaseAEliminar(null);
    } finally {
      setEstadoEliminar(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center p-10 space-y-6">
      <h1 className="text-3xl font-bold">
        Horario Docente {docente?.firstName} {docente?.lastName}
      </h1>

      {loading ? (
        <p>Cargando horario...</p>
      ) : (
        <>
          <HorarioDocenteCompleto
            horarios={horario || []}
            setClaseSeleccionada={handleClaseSeleccionada}
            idDocente={docente?.id}
            estadoEliminar={estadoEliminar}
            horasIni={horasIni}
            horasFin={horasFin}
          />

          <section
            aria-labelledby="horario-descrito-titulo"
            className="w-full max-w-5xl rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="horario-descrito-titulo"
                className="text-xl font-bold text-[#78211E]"
              >
                Horario descrito
              </h2>
              {horarioDescrito.length > 0 && (
                <Button type="button" onClick={copiarHorario}>
                  Copiar horario
                </Button>
              )}
            </div>
            {horarioDescrito.length > 0 ? (
              <ul className="mt-4 list-disc space-y-2 pl-5 text-gray-700">
                {horarioDescrito.map(({ dia, horas }) => (
                  <li key={dia}>
                    <strong>{dia}:</strong> {horas}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-gray-600">No hay bloques asignados.</p>
            )}
          </section>

          {mostrarEnlacesClases && (
            <div className="w-full max-w-5xl">
              <h2 className="mb-3 text-xl font-bold text-[#78211E]">
                Enlaces de clases
              </h2>
              <Tabla
                encabezado={["Clase", "Área", "Meet", "Classroom"]}
                datos={clasesConEnlaces.map((clase) => [
                  clase.clase,
                  clase.area,
                  renderLink(clase.urlMeet, "Abrir Meet"),
                  renderLink(clase.urlClassroom, "Abrir Classroom"),
                ])}
                filtrar={false}
              />
            </div>
          )}
        </>
      )}
      <div className="flex justify-center items-center space-x-4 mt-4">
        <ButtonNegative onClick={() => setMostrarHorarioCompleto(false)}>
          Atrás
        </ButtonNegative>
        {!soloLectura && (
          <Button onClick={() => setEstadoEliminar(!estadoEliminar)}>
            {estadoEliminar ? "Eliminando Clase" : "Eliminar Clase"}
          </Button>
        )}
      </div>
      <ConfirmModal
        open={!!claseAEliminar}
        title="Eliminar clase asignada"
        message={`Se eliminará la clase "${claseAEliminar?.clase || ""}" del horario del docente. Esta acción no se puede deshacer.`}
        confirmText="Eliminar clase"
        isLoading={false}
        onCancel={() => setClaseAEliminar(null)}
        onConfirm={handleConfirmarEliminarClase}
      />
    </div>
  );
};
