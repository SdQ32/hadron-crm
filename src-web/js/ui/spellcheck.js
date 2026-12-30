/**
 * src-web/js/hadron_spellcheck.js
 * HADRON v1.3.4 — Corrector Ortográfico Offline (es_AR Masivo + Inglés)
 * Actúa en Notas y campos de texto largo (descripciones, observaciones, speech).
 * Incluye subrayado rojo ondulado, popover al pasar el mouse con sugerencias
 * (Damerau-Levenshtein) y diccionario personal reiniciable desde Opciones → General.
 */
(function () {
  'use strict';

  const DICT_KEY = 'hadron_spell_custom_dict_v1';
  const ENABLED_KEY = 'hadron_spell_enabled_v1';

  // Léxico base offline ES (general + rioplatense + oficina/software + inmobiliario) + EN (alta frecuencia)
  const BASE_WORDS_RAW = `
    a al algo algun alguna algunas alguno algunos alla alli ante antes aquel aquella aquellas aquello aquellos aqui aca asi aun aunque
    bajo bien bueno buena buenos buenas cada casi como con contra cual cuales cuando cuanto cuanta cuantos cuantas de del desde donde dos
    el ella ellas ello ellos en entre era eran es esa esas ese eso esos esta estaba estaban estado estamos estan estar este esto estos
    fue fueron ha habia habian han has hasta hay hemos la las le les lo los mas me menos mi mis mismo misma mismos mismas mucho mucha muchos muchas
    muy nada nadie ni no nos nosotros nosotras nuestra nuestras nuestro nuestros nunca o otra otras otro otros para pero poco poca pocos pocas poder
    por porque primero primera primeros primeras puede pueden puedo pues que quien quienes se sea sean segun ser sera seran si sido siempre sin sino sobre solo
    somos son soy su sus tambien tampoco tan tanto tanta tantos tantas te tengo tener tiene tienen tipo toda todas todo todos tu tus un una
    unas uno unos usted ustedes va vamos van ver vez veces vos voy y ya yo

    abajo abierto abierta abrir acabar acaso accion acciones aceptar acerca acompanar acordar acuerdo acuerdos acreditar actividad actividades activo activa
    actual actualidad actualizar actualizado adecuada adecuado ademas administracion administrar administrador adentro adquirir adelante ademas adonde afuera
    agencia agenda agente agregar agua aguas ahi ahora aire ajustar ajuste al alcance alcanzar alegar alejar algo alguien algun alguna alguno alrededor
    alterar alternativa alto alta altura alumno alumna alquilar alquiler alquilado alquilada alzar amable amanecer amar amarillo ambiente ambientes ambos ambas amigo amiga amistad amplio amplia
    analisis analizar ancho ancha andar angosto angosta animal animo anillo ano anos anterior antes antiguedad antiguo antigua anunciar anuncio anadir
    apagar aparato aparecer apariencia aparte apenas apertura aplicar aplicacion apoyar apoyo apreciar aprender aprobar aprovechar aproximado apuntar apunte
    aquel aquella aquello aqui arbol arboles archivo archivos area areas argumento armar arriba arreglar arreglo asegurar asi asiento asignar asistir asociar
    aspecto asunto atacar atencion atender atento atenta atras atravesar aumentar aumento aun aunque auto autobus automatico autor autoridad autorizar auxiliar
    avanzar avance avenida aviso avisar ayer ayuda ayudar azul

    bajar bajo baja balance balcon banco bancario banda bano banos barato barata barra barrio base basico basica bastante bastar bateria baulera beber
    belleza bello bella beneficio beneficiar bien bienes bienvenida blanco blanca bloque bloquear boca bolsa boleto bomba bonito bonita borde borrar bosque
    boton botones brazo breve brillar brisa broma bueno buena bulevar bulto buscador buscar busqueda

    caballero caballo cabeza cable cada cadena caer cafe caja cajon calcular calculo caldera calefaccion calendario calidad calido calida calle calor
    calzada cama camara cambiar cambio caminar camino camion camisa campana campo canal cancelar candidato cantidad canto capa capacidad capaz capital
    capitulo captar captura cara caracter caracteristica caracteristicas carbon carcel carga cargar cargo carino carne caro cara carpeta carrera carro
    carta cartel cartera casa casar casi caso casos castigo catalogo categoria categorias causa causar cazar ceder celebrar celda celular cena cenar
    central centro cerca cercano cercana cero cerrar cerradura certeza certificado certificar cesar ciclo cielo ciencia ciento cierto cierta cifra cima
    cinco cine cinta circulo circunstancia cita citar ciudad ciudadano ciudadana civil claridad claro clara clase clasico clasificar cliente clientes
    clima clinica club cobrar cobro coche cochera cocina cocinar codigo coger coincidir cola colaborar coleccion colega colegio colgar colocar color
    columna columnas combinar comentar comentario comentarios comenzar comer comercial comercializacion comercio comida comision comite como comodo comoda
    compania companero comparar compartir compas competir competencia compilar completo completa completar complejo componente componer compra comprador
    compradora comprar comprender comprobar compromiso computacion computadora comun comunicacion comunicar comunidad con concebir conceder concepto
    concertar conciencia concluir conclusion concreto condena condicion condiciones conducir conducta conectar conexion conferencia confiar confianza
    configuracion configurar confirmar conflicto conforme confundir conjunto conocer conocimiento conquistar consecuencia conseguir consejo consentir
    conservar considerar consistir consola constancia constante constar construir construccion consultar consulta consumidor consumir contacto contactacion
    contar contemplar contener contenido contestar contexto contiguo continuar continuo contra contrato contratos contribuir control controlar convencer
    conveniencia conveniente convenio conversar conversacion convertir convocar coordinar copia copiar corazon corbata correcto correcta corrector corregir
    correo correr corriente cortar corte corto corta cosa cosas cosecha costa costar costo costos costumbre crear creacion crecer crecimiento credito
    creer crisis cristal criterio cronologia cronologico cruzar cruz cuadro cual cualidad cualquier cualquiera cuando cuanto cuarto cuarta cuatro cubrir
    cubierta cuenta cuento cuerda cuerpo cuestion cuidar cuidado culpa cultivar cultura cumplir cumpleanos cuota cuotas cura curar curso curva

    dado dar dato datos de debajo deber debil decada decidir decision decir declarar decorar decreto dedicar dedo defender defensa definir definicion
    definitivo dejar del delante delegar delgado delicado demanda demandar demas demostrar demora dentro denunciar departamento depto depender deposito
    derecho derecha derivar derrumbar desaparecer desarrollar desarrollo descansar descanso descargar desconectar desconocer describir descripcion descubrir
    descubrimiento descuento desde desear deseo desempenar deshacer designar deslizamiento deslizar desorden despachar despacho despedir despertar despues
    destacar destino destruir detalle detallar detectar detener determinar detras deuda devolver dia dialogo diario dibujar dibujo diccionario dicho dicha
    diciembre dictar diente dieta diez diferencia diferenciar diferenciacion dificil dificultad difundir digital digno dinero dios diploma direccion
    directo directa director directora dirigir disciplina disco disculpa disculpar discurso discutir discusion disenar diseno disfrutar disminuir disponer
    disponible disposicion distancia distante distinto distribuir distribucion distrito diverso dividir division doble doce doctor documento documentos
    dolar dolares doler dolor domicilio domingo dominar dominio donde dormir dormitorio dos dosis duda dudar dueno duena dulce duplicar durante durar duro

    echar economia economico edificio editar edicion editor editorial educacion educar efecto efectivo eficaz ejecutar ejecucion ejemplo ejercer ejercicio
    el elaborar elegir elemento elevar eliminar ella ello ellos emision emitir emocion empezar empleado emplear empleo empresa empresario empujar en
    encabezado encajar encaminar encantar encargo encargar encender encerrar encima encontrar encuentro energia enero enfatizar enfermedad enfermo enfocar
    enfoque enfrentar enganar enlace enlazar enorme ensenar entender entero entera entonces entrada entrar entregar entrega entrenar entrevista enviar
    envio epoca equipo equilibrar equilibrio equivaler equivocar era error errores escala escalera escapar escasez escena escenario esclarecer escoger
    esconder escribir escritura escritorio escuchar escuela ese esfuerzo espacio espada espalda espanol especial especialista especie especifico especificar
    espectaculo espejo espera esperar espeso espiritu esposa esposo esquema esquina establecer establecimiento estacion estado estadistica estandar
    estanque estar estatico estatua este estilo estimar estimular esto estrella estrenar estructura estudiante estudiar estudio etapa eterno etiqueta
    etiquetar euro evaluar evaluacion evento eventos eventual evidencia evidente evitar evolucion evolucionar exacto exactamente exagerar examen examinar
    exceder excelente excepcion exceso exclusivo exclusiva excursiones excusa exhibir exigir existencia existir exito exitoso expandir expectativa
    expediente experiencia experimentar experto explicar explicacion explorar explotar exponer exportacion exportador exportar exposicion expresar expresion
    extender extension exterior externo extra extraer extranjero extrano extraordinario extremo

    fabrica fabricar facil facilidad facilitar factor factura facultad fallar fallo falsa falso falta faltar familia familiar famoso fantasma farmacia
    fase fastidio fatal favor favorable favorecer febrero fecha fechas federal felicidad feliz femenino fenomeno feo feria ferrocarril fiesta figura
    figurar fijar fijo fila filtrar filtro fin final finalizar finalmente financiar financiacion financiero finca fino firma firmar firme fiscal fisico
    flecha flechas flexible flor flotar fluir flujo foco folio fondo forma formal formar formato formula formular formulario foro fortalecer fortaleza
    fortuna forzar foto fotografia fotos fraccion fracasar fracaso fragil fragmento frances franco frase frecuencia frecuente frente fresco frio frontera
    fruta fruto fuego fuente fuera fuerte fuerza fuga funcion funcional funcionar funcionamiento funda fundacion fundamental fundar fundir furia futuro

    gafas galeria galpon ganar ganancia garantia garantizar gas gastar gasto gastos gato general generalmente generar genero generoso gente geografia
    gerente gestion gestionar gesto gigante gimnasio girar giro global gloria gobierno golpe golpear goma gordo gorra gota gozar grabacion grabar gracia
    gracias grado gradual grafica grafico graficos gran grande granito grano gratis gratuito grave gravedad griego gris gritar grito grupo guante guardar
    guardia guerra guia guiar guion gustar gusto

    haber habil habilidad habitacion habitar habito habitual hablar hacer hacia hacienda hall hallar hambre hasta hay hazana hecho hectarea helado hembra
    heredar herencia herida herir hermano hermana herramienta hervir hielo hierro hija hijo hilo hipoteca hipotecario historia historico hogar hoja hola
    hombre hombro homenaje hondo honesto hongo honor honorarios hora horario horizonte horizontal hormigon horno hospital hotel hoy hueco huelga huella
    hueso huesped huevo huir humano humedo humedad humilde humor hundir

    icono ida idea ideal idealmente identificar identidad idioma igual igualdad igualmente ilegal iluminar iluminacion ilusion imagen imagenes imaginar
    imitar impacto impedir imperio implementar implicar imponer importacion importar importancia importante importe imposible impresion impresionar impresora
    imprimir impulso inaugurar incapaz incendio incentivar incluir inclusive incluso incomodo incorporar incorrecto incrementar incremento independiente
    indicar indicacion indice indigena indirecto individuo individual industria industrial inestable inevitable infancia infantil inferior infinito inflacion
    influencia influir informacion informar informatica informe infraestructura ingenieria ingeniero ingles ingresar ingreso inhabilitar inicial inicialmente
    iniciar inicio inmediato inmenso inmueble inmobiliaria inmobiliario innovacion inquilino inscribir inscripcion insecto insertar insistir inspeccion
    inspeccionar inspirar instalacion instalador instalar instante instinto institucion institucional instruccion instrumento insuficiente integrar
    integral integridad inteligencia inteligente intencion intentar intento interactuar interactivo intercambiar intercambio interes interesar interesante
    interfaz interior intermedio interno internacional internet interpretar interruptor intervalo intervenir intervencion intimo introducir introduccion
    inundacion inutil invadir invalidar inventario inversion inversor invertir investigar investigacion invitar invitacion invierno involucrar inyectar
    ir ira ironia irregular isla aislado aislamiento izquierdo izquierda

    jabon jamas jardin jefe jefa jerarquia joven joya jubilacion juez jugar jugada jugador juicio julio junio junta juntar junto jurar juridico justo
    justicia justificar juventud

    kilo kilogramo kilometro kilometros kiosco

    labio labor laboral laboratorio lado ladron lago lagrima lamina lampara lana lanzar lapiz largo larga lastima lata lateral lavadero lavar lazo leal
    leccion leche lector lectura leer legal legar legislativo legitimo lejano lejos lengua lenguaje lento lenta leon letra levantar leve ley leyes liberar
    libertad libre libreria libro licencia lider liderar liderazgo liga ligar ligero limite limitar limon limpiar limpieza limpio linea lineal lineas
    lingote lio liquidar liquido lista listar listo literatura litro liviano llama llamada llamar llave llegada llegar llenar lleno llevar llorar llover
    lluvia lo local localidad localizar locura logica logico lograr logro loma longitud losa lote lotes lucha luchar luego lugar lujo luminoso luna lunes
    luz

    madera madre maduro maestro magico magnitud maiz mal maleta malo mala mama manana mancha mandar mando manejar manejo manera manga manifestar mano
    manta mantener mantenimiento manual manzana mapa maquina mar maravilla marca marcar marco marea margen marido marino marmol marron martes marzo mas
    masa mascara matar matematica materia material maternal matricula matrimonio maximo mayor mayoria mecanismo mecanico medalla media mediar medico
    medida medir medio mediodia mejor mejora mejorar memoria mencionar menor menos mensaje mensajeria mensual mente mentir mentira menu menudo mercado
    mercaderia mercancia merecer merito mes mesa meses meta metal meter metodo metro metros mezcla mezclar miedo miel miembro mientras miercoles mil
    milagro militar millon mimo minimo ministerio minorista minuto mio mirar mirada misa mismo misterio mitad mitin mito movil movilidad mobiliario moda
    modalidad modelo moderar moderno modestia modificar modificacion modo modulo modulos mojar molde molestar molestia momento moneda monitor monoambiente
    montana montar monto monton monumento moral morar morder moreno morir mostrar motivo motor mover movimiento muchacho mucho muda mudar mueble muebles
    muerte muerto muestra muestreo mujer mula multa multiplicar multitud mundial mundo municipal municipio muneca muro musica musical mutuo muy

    nacer nacimiento nacion nacional nada nadar nadie naranja nariz narrar natural naturaleza navegar navegador navidad necesario necesidad necesitar negar
    negativo negocio negocios negro nene nervio nervioso neto neutro ni niebla nieta nieto nieve ningun ninguna ninguno nina nino nivel niveles no noble
    noche nocion nodo nombrar nombre nomina nordeste noreste norma normal normalmente normativo noroeste norte nos nosotros nota notable notar notas
    noticia notificacion notificar noviembre nube nucleo nudo nuestra nuestro nueva nuevo nuez nulo numero numeros numerico nunca nutrir

    obedecer objetivo objeto obligacion obligar obra obrero observar observacion obstaculo obtener ocasion occidental occidente oceano ocho octubre ocupar
    ocurrir odio oeste ofender oferta oficial oficina oficio ofrecer oido oir ojo ola oler olor olvidar olvido omitir once onda opcion opciones operar
    operacion operador operativo opinar opinion oponer oportunidad oportuno oposicion optica optimismo optimizar optimo orden ordenar ordinario organico
    organismo organizacion organizar organo orgullo orientacion orientar origen original originar orilla oro orquesta oscuro oso otono otorgar otro otra
    oveja oxigeno

    paciencia paciente pacto padecer padre pagar pagina paginas pago pagos pais paisaje paja pajaro pala palabra palabras palacio palanca palido palma palo
    pan panaderia panel panico pantalla pantalon panuelo papa papel paquete par para parada paraguas paralelo parar parcela parcial parecer pared paredes
    pareja pariente parque parrafo parrilla parrillero parte participar participacion particular partida partido partir parto pasar pasado pasaje pasajero
    pasaporte pasillo paso pasta pastilla pasto pata patio patria patrimonio patron pausa pavada pavimento paz peaje pecho pedal pedir pegar peinar
    pelicula peligro peligroso pelo pelota pena pensar pensamiento pension peor pequeno pera percibir perder perdida perdurar pereza perfecto perfectamente
    perfil perforar perfume periodico periodo perjudicar permanecer permanente permiso permitir pero permuta perro perseguir persona personaje personal
    personalidad perspectiva pertenecer pesar pesca pescar peso pesimo peticion pez piano picar pico pie piedra piel pierna pieza pila pileta piloto
    pincel pino pintar pintura pinza pipa piscina piso pista pistola placa placard placer plan plancha planeamiento planear planeta planificar planilla
    plano planta plantar plastico plata plataforma plato playa plaza plazo pleno pliego plomo pluma plural poblacion pobre poco poder poderoso poema
    poesia poeta polemica policia politica politico polo polvo poner popular por porcentaje porcion porque portal portales portar porte portero porton
    posar poseer posesion posibilidad posible posicion positivo posponer post postal poster posterior postre postura potable potencia potencial potenciar
    pozo practica practicar practico prado precaucion precio precioso precisar preciso predecir predominar preferencia preferir pregunta preguntar preliminar
    premio prenda prensa preocupacion preocupar preparar preparacion presencia presentar presentacion presente preservar presidente presion presionar
    prestamo prestar prestigio presumir presupuesto pretender prevalecer prevenir prevencion previo prima primaria primavera primer primero primo principal
    principalmente principio prioridad prisa prision privado privilegio probar problema problemas procedimiento proceder procesar proceso proclamar producir
    produccion productivo producto productos profesion profesional profesor profesora profundidad profundo programa programar programacion progreso prohibir
    prolongar promesa prometer promedio promover promocion pronto pronunciar propiedad propiedades propietario propio proponer proporcion proporcional
    proposito propuesta prorroga proteger proteccion protesta protestar protocolo provecho proveer proveedor provenir provincia provincial provision
    provisional provocar proximo proxima proyecto proyectar prueba psicologia publicacion publicar publico pueblo puente puerta puerto pues puesto pulgada
    pulir pulmon pulso punta punto puntual pupila pureza puro purpura

    que quebrar quedar queja quejar quemar querer queso quien quieto quimica quince quincho quinientos quinta quinto quitar quiza quizas

    rabia racion radar radiador radiante radical radio raiz rama ramo rana rango rapido rapidez raro rastro rato raton raya rayo raza razon razonable
    reaccion reaccionar real realidad realizar realmente reanudar rebaja rebajar rebelde recabar recaer recargar receso receta recibir recibidor recibo
    reciclado reciclar reciente recientemente recinto reclamar reclamo recobrar recoger recomendar recomendacion recompensa reconocer reconocimiento
    recordar recordatorio recorrer recorrido recortar recorte recrear rectangulo recto recuperar recuperacion recurso recursos red redactar redaccion
    redondo reducir reduccion reemplazar reemplazo refaccion refaccionar referencia referir reflejar reflejo reforma reformar reforzar refrescar refugio
    regalar regalo regir region regional registrar registro regla reglamento regresar regreso regular regulacion reina reino reir relacion relacionar
    relajar relatar relato relativo relevancia relevante relieve reloj rellenar remar rematar remate remedio remitir remoto remover remuneracion renacer
    rendicion rendimiento rendir renglon renovacion renovar renta rentabilidad rentable renunciar reordenar reparar reparacion repartir reparto repasar
    repaso repetir replica replicar reponer reportar reporte reposo representar representacion representante reproducir repuesto reputacion requerir
    requisito rescatar rescate reserva reservar reservado residencia residencial residir residuo resistir resistencia resolucion resolver respaldo
    respaldar respecto respetar respeto respirar responder responsabilidad responsable respuesta resta restablecer restante restar restaurante restaurar
    resto restriccion restringir resultado resultados resultar resumen resumir retardo retener retirar retiro reto retomar retornar retorno retrasar
    retraso retrato retroceder reunir reunion revelar revender reventa reverencia revertir reves revisar revision revista revivir revocar revolver rey
    rezar rico ridiculo riego rienda riesgo rigido rigor rincon rio riqueza risa ritmo rival robar robo robot roca rodar rodear rodilla rogar rojo rol
    rollo romano romance romper ronda ropa rosa rostro rotacion rotar roto rotulo rutina rubio rubro rueda ruego ruido ruina rumbo rumor rural ruta

    sabado sabana saber sabiduria sabio sabor sacar saco sacudir sagrado sala salario saldo salida salir salon salpicar salsa saltar salto salud saludable
    saludar saludo salvaje salvar salvo sanar sancion sandalia sangre sano santo sapo saqueo sarten sastre satelite satisfaccion satisfacer satisfecho
    secar seco secretaria secretario secreto sector secuencia secuenciar secundario sed seda sede seguir seguimiento segun segundo seguridad seguro seis
    seleccion seleccionar selector sello selva semana semanal semanas semblante sembrar semejante semestre semilla semipiso sencillo senda seno sensacion
    sensible sentido sentimiento sentar sentarse sentencia sentir sena senal senalar senor senora senorita separacion separar septiembre sequia ser serie
    seriedad serio sermones servicio servicios servidor servir sesion sesenta setenta severo sexo sexto si siempre sierra siete siglo significado significar
    signo siguiente silaba silencio silla sillon simbolo simbolico simetria similar simple simplemente simplificar simular simulador simultaneo sin sincero
    sindicato singular sino sintaxis sintesis sintoma siquiera sirviente sistema sistematico sitio situacion situar sobra sobrar sobre sobrecarga sobrino
    social sociedad socio socioeconomico socorro sofa sol solamente solar soldado soldar soledad solemne soler solicitar solicitud solidario solido solo
    soltar solucion solucionar solventar sombra sombrero someter sonar sonido sonreir sonrisa sonar sopa soplar soporte soportar sordo sorprender sorpresa
    sorteo sospecha sospechar sostener sotano suave suavizar subir subasta subcarpeta subconjunto subgrupo subir subraya subrayar subrayado subsidio
    sustancia sustituir sustituto subtitulo subtotal sucursal sudar sudeste sudoeste suegro suelo sueno suerte suficiente suficientemente sufrir sugerencia
    sugerir suicidio sujeto suma sumar sumario sumergir suministrar suministro sumo super superar superficie superior supermercado suplemento suponer
    supremo suprimir supuesto sur sureste surgir suroeste surtir suspender suspension sustentar susto sutil suyo suya

    tabaco tabla tablero tablas tablon tacita tactica tacto tajar tal taladro talento talla tallar taller tallo tamano tambien tambor tampoco tan tanque
    tanto tapa tapar tapiz taquilla tardar tarde tardio tarea tareas tarifa tarjeta tasa tasacion tasar taza te teatro techo tecla teclado tecnica tecnico
    tecnologia tejer tejido tela telecomunicacion telefono telegrama television tema temblar temer temor temperatura tempestad templado templo temporada
    temporal temporario temprano tender tenedor tener tenis tension tentar tentativa teologia teoria terapeutico tercer tercero terminar terminacion
    termino termometro ternura terraza terremoto terreno terrible territorio terror tesis tesoro test testigo testimonio texto textos tia tibio tiempo
    tienda tienta tierno tierra tieso tigre tijera tilde timbre timido timon tina tinta tinte tipo tipico tira tirar tiro titular titulo tiza toalla
    tobillo tocar tocino todavia todo tolerancia tolerar toma tomar tomate tono tonteria tonto topar tope toque torcer tormenta tornillo torno toro torpe
    torre torta tortilla tos toser total totalidad totalmente trabajador trabajar trabajo trabar tradicion tradicional traduccion traducir traer trafico
    tragar tragedia trago traicion traer traje trama tramite tramitar tramo trampa tranquilo tranquilidad transaccion transcurrir transferir transferencia
    transformar transformacion transicion transitar transito transmitir transmision transparente transporte transportar trapo tras trascender trasladar
    traslado traspasar traspaso trastorno tratar tratamiento trato traves trayectoria traza trazar trebol trece tregua treinta tren trenza trepar tres
    triangulo tribu tribunal tributo trigo trimestre trinidad triplex triple triste tristeza triunfo trocar trompeta tronco trono tropa tropezar trozo
    truco trueno tu tubo tuerca tumba tumor tunel tupido turbio turismo turista turno tutela tutor tuyo tuya

    ubicar ubicacion ultimo ultimamente umbral un una unanimidad unidad unificar uniforme union unir universo universal universidad universitario uno unos
    untar uña urbano urgencia urgente urna usar uso usted ustedes usual usuario util utilidad utilizar uva

    vaca vacacion vacaciones vaciar vacio vacuna vacunar vagar vago vagon vaina vajilla vale valencia valer valiente valido validez valija valla valle
    valor valorar valoracion valvula vamos vanidad vano vapor vara variable variacion variar variedad varios varon vaso vasto vecindad vecino vector
    vehiculo veinte vejez vela velar veleta velo velocidad veloz vena vencer vencimiento venda vendar vendedor vendedora vender vendida vendido veneno
    vengar venganza venir venta ventaja ventana ventanilla ventilacion ventilar ver verano verbal verdad verdadero verde verdura vereda verguenza verificar
    verificacion verso version verter vertical vertice vestidor vestido vestir veta veterinario vez via viable viajar viaje viajero vibrar vicio victima
    victoria vida video vidrio viejo viento vientre viernes viga vigente vigencia vigilar vigor vil villa vinculo vincular vino violar violencia violento
    violeta violin virgen viril virtual virtud virus visa visera visible vision visita visitar vispera vista vistazo visual visualizar vital vitamina
    vitrina viuda viudo vivencia vivienda vivir vivo vocabulario vocal vocacion volar volcan volcar volumen voluntario voluntad volver vomitar votar voto
    voz vuelo vuelta vuestro vuestra vulgar vulnerable

    whatsapp web wifi window windows

    y ya yacer yate yegua yema yerno yeso yo yodo yoga yugo yunque

    zafiro zaga zanja zapateria zapatilla zapato zarpar zona zonas zoologico zorro zumbido zumo zurdo

    the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what
    so up out if about who get which go me when make can like time no just him know take people into year your good some could them see other than then now look
    only come its over think also back after use two how our work first well way even new want because any these give day most us
    house apartment property real estate sale rent lease price offer client owner buyer tenant agent broker meeting visit call email message note notes task tasks
    calendar schedule follow up search location address map street avenue neighborhood city area square meters bedroom bedrooms bathroom bathrooms kitchen living room
    balcony terrace garden pool garage parking floor building new modern bright quiet excellent condition available contact details update save delete edit create
    hello hi thanks thank you please regards best morning afternoon evening confirm confirmed pending completed active draft report document file backup
    export import folder category categories text spellcheck dictionary error errors fix version stable nightly release installer download window system user
    click select focus keyboard arrow enter escape open close tab tabs panel slide sidebar layout grid table chart graph list item items filter sort

    dorm dorms apto apta aptos aptas depto deptos dto dtos dpto dptos amb ambs mts sup cub semicub descub coch hab habs
    pb pa uf ph av avda bv bvard blvd esq nro num usd ars exp api tgi assa epe bcra uva cuit cuil dni cbu cvu iva iibb afip arca
    cocir cucicba ficha ref cod tel cel wsp wpp hs hrs min seg aprox incl excl cta ctas finan antig refac recic estren inmed
    disp cons prop cli inq com hon gtos esc bol res pos sum gym bbq ac aa calef rad dvh pvc led wifi cctv porcel ceram
    plac vest lav balc terr pat jard pil quinch parr int ext

    rosario funes roldan fisherton pichincha echesortu alberdi arroyito baigorria granadero casilda carcarana lorenzo nicolas
    perez soldini alvear esther ibalucea ricardone timbues cordoba mendoza buenos aires santa fe parana rafaela venado tuerto
    palermo belgrano recoleta caballito orono pellegrini corrientes mitre sarmiento riobamba cerrito ituzaingo dorrego moreno
    balcarce catamarca salta jujuy tucuman urquiza rioja san juan luis lourdes abasto sexta martin tablada saladillo suizo
    arroyo seco pueblo puerto general argentina uruguay chile brasil paraguay espana italia
    maria jose carlos diego lucas matias santiago federico sebastian alejandro fernando gabriel daniel pablo rodrigo gonzalo
    ignacio facundo agustin tomas franco bruno nicolas javier sergio gustavo marcelo eduardo ricardo roberto jorge luis alberto
    miguel angel pedro raul hector oscar ruben hugo victor claudio cristian ezequiel maximiliano leandro damian esteban adrian
    laura paula carolina andrea florencia camila sofia valentina lucia martina victoria julieta agustina micaela romina veronica
    natalia silvina patricia claudia marcela monica graciela susana alicia ana elena rosa silvia mariana valeria cecilia daniela
    gisela soledad belen rocio milagros lorena vanesa cintia sabrina karina liliana beatriz norma marta mirta olga teresa

    soy eres sos es somos son era eras eramos eran fui fuiste fue fuimos fueron sere seras sera seremos seran seria serias seriamos serian sea seas seamos sean fuera fueras fueramos fueran fuese fueses sido siendo
    estoy estas esta estamos estan estaba estabas estabamos estaban estuve estuviste estuvo estuvimos estuvieron estare estaras estara estaremos estaran estaria estarias estariamos estarian este estes estemos esten estuviera estuvieras estuviese estado estando
    tengo tienes tenes tiene tenemos tienen tenia tenias teniamos tenian tuve tuviste tuvo tuvimos tuvieron tendre tendras tendra tendremos tendran tendria tendrias tendriamos tendrian tenga tengas tengamos tengan tuviera tuvieras tuviese tenido teniendo
    hago haces hace hacemos hacen hacia hacias haciamos hacian hice hiciste hizo hicimos hicieron hare haras hara haremos haran haria harias hariamos harian haga hagas hagamos hagan hiciera hicieras hiciese hecho haciendo
    puedo puedes podes puede podemos pueden podia podias podiamos podian pude pudiste pudo pudimos pudieron podre podras podra podremos podran podria podrias podriamos podrian pueda puedas podamos puedan pudiera pudieras pudiese podido pudiendo
    quiero quieres queres quiere queremos quieren queria querias queriamos querian quise quisiste quiso quisimos quisieron querre querras querra querremos querran querria querrias querriamos querrian quiera quieras queramos quieran quisiera quisieras quisiese querido queriendo
    voy vas va vamos van iba ibas ibamos iban ire iras ira iremos iran iria irias iriamos irian vaya vayas vayamos vayan ido yendo
    veo ves ve vemos ven veia veias veiamos veian vi viste vio vimos vieron vere veras vera veremos veran veria verias veriamos verian vea veas veamos vean viera vieras viese visto viendo
    doy das da damos dan daba dabas dabamos daban di diste dio dimos dieron dare daras dara daremos daran daria darias dariamos darian de des demos den diera dieras diese dado dando
    vengo vienes venis viene venimos vienen venia venias veniamos venian vine viniste vino vinimos vinieron vendre vendras vendra vendremos vendran vendria vendrias vendriamos vendrian venga vengas vengamos vengan viniera vinieras viniese venido viniendo
    digo dices decis dice decimos dicen decia decias deciamos decian dije dijiste dijo dijimos dijeron dire diras dira diremos diran diria dirias diriamos dirian diga digas digamos digan dijera dijeras dijese dicho diciendo
    pongo pones pone ponemos ponen ponia ponias poniamos ponian puse pusiste puso pusimos pusieron pondre pondras pondra pondremos pondran pondria pondrias pondriamos pondrian ponga pongas pongamos pongan pusiera pusieras pusiese puesto poniendo
    salgo sales salis sale salimos salen salia salias saliamos salian sali saliste salio salimos salieron saldre saldras saldra saldremos saldran saldria saldrias saldriamos saldrian salga salgas salgamos salgan saliera salieras saliese salido saliendo
    se sabes sabe sabemos saben sabia sabias sabiamos sabian supe supiste supo supimos supieron sabre sabras sabra sabremos sabran sabria sabrias sabriamos sabrian sepa sepas sepamos sepan supiera supieras supiese sabido sabiendo
    traigo traes trae traemos traen traia traias traiamos traian traje trajiste trajo trajimos trajeron traere traeras traera traeremos traeran traeria traerias traeriamos traerian traiga traigas traigamos traigan trajera trajeras trajese traido trayendo
    he has ha hay hemos han habia habias habiamos habian hubo habre habras habra habremos habran habria habrias habriamos habrian haya hayas hayamos hayan hubiera hubieras hubieramos hubieran hubiese habido habiendo
    cuenta cuentan cuento cuentas cuente cuenten encuentra encuentran encuentro encuentras encuentre encuentren muestra muestran muestro muestras muestre muestren
    vuelve vuelven vuelvo vuelves vuelva vuelvan mueve mueven muevo mueves mueva muevan duerme duermen duermo duermes duerma duerman
    siente sienten siento sientes sienta sientan pide piden pido pides pida pidan sigue siguen sigo sigues siga sigan sirve sirven sirvo sirves sirva sirvan
    elige eligen elijo eliges elija elijan mide miden mido mides mida midan cierra cierran cierro cierras cierre cierren
    empieza empiezan empiezo empiezas empiece empiecen comienza comienzan comienzo comienzas comience comiencen piensa piensan pienso piensas piense piensen
    entiende entienden entiendo entiendes entienda entiendan pierde pierden pierdo pierdes pierda pierdan defiende defienden atiende atienden extiende extienden
    recuerda recuerdan recuerdo recuerdas recuerde recuerden renueva renuevan cuesta cuestan prueba prueban aprueba aprueban comprueba comprueban
    construye construyen incluye incluyen distribuye distribuyen contribuye contribuyen constituye constituyen concluye concluyen excluye excluyen sustituye sustituyen
    dispone disponen dispongo disponga dispongan propone proponen supone suponen impone imponen expone exponen compone componen repone reponen
    mantiene mantienen mantengo mantenga contiene contienen obtiene obtienen sostiene sostienen detiene detienen conviene convienen proviene provienen
    ofrece ofrecen ofrezco ofrezca ofrece pertenece pertenecen permanece permanecen aparece aparecen desaparece desaparecen crece crecen establece establecen
    reconoce reconocen desconoce desconocen merece merecen produce producen produzco produzca introduce introducen conduce conducen traduce traducen reduce reducen
    posee poseen consta constan brinda brindan destaca destacan ubica ubican accede acceden ingresa ingresan egresan comunica comunican conecta conectan
    presenta presentan permite permiten otorga otorgan garantiza garantizan asegura aseguran combina combinan integra integran completa completan
    mejora mejoran amplia amplian supera superan alcanza alcanzan desarrolla desarrollan equipa equipan amobla amoblan amoblado amoblada amoblados amobladas
    ilumina iluminan ventila ventilan climatiza climatizan pinta pintan refacciona refaccionan recicla reciclan termina terminan finaliza finalizan
    estrena estrenan reserva reservan vende venden alquila alquilan escritura escrituran habilita habilitan autoriza autorizan aprueba aprueban
    certifica certifican instala instalan incorpora incorporan proyecta proyectan divide dividen separa separan une unen integra integran
    luminoso luminosa luminosos luminosas espacioso espaciosa espaciosos espaciosas funcional funcionales moderno moderna modernos modernas
    excelente excelentes impecable impecables amplio amplia amplios amplias comodo comoda comodos comodas calido calida calidos calidas
    reciclado reciclada reciclados recicladas estrenar refaccionar remodelado remodelada remodelados remodeladas equipado equipada equipados equipadas
    ventilado ventilada ventilados ventiladas iluminado iluminada iluminados iluminadas climatizado climatizada arbolado arbolada parquizado parquizada
    semipiso semipisos contrafrente

    comedor living toilette porcelanato ceramico granito marmol parquet flotante aberturas aluminio pvc vidrio doble dvh
    contactar agendar asesorar negociar remodelar subdividir parcelar lotear parquizar climatizar amoblar
    abl cloacas asfalto pavimento solarium pergola loft penthouse chalet cabana chacra consultorio
    cruzada cruzado integrado integrada equipado equipada amoblado amoblada cubierto cubierta semicubierto semicubierta descubierto descubierta
 balcones terrazas patios jardines cocheras bauleras vestidores placares lavaderos quinchos parrilleros
    baldio baldios ferreas ferreo cercar cercado electrica electrico factibilidad esenciales esencial
    expansion emplaza emplazado emplazamiento consolidada consolidado proyeccion urbanistica urbanistico entorno
    catastral catastro mensura subdivision loteo parcelario escrituracion fideicomiso medianera contrafrente
    cloacal pavimentado vereda consorcio copropiedad honorarios matricula locacion garante preventa

    amenities amenity mail mails email emails zonaprop argenprop adinco mercadolibre meli propia tokko xintel properati remax mapaprop
    facebook marketplace instagram linkedin youtube google maps drive gmail outlook zoom meet telegram hadron gemini
    android ios macos linux excel word pdf pdfs csv zip json html url urls link links site app apps crm crms sig gps lan
    backup backups cloud offline online sync hash token login logout perfil perfiles chat chats inbox spam tag tags hashtag hashtags
    post posts feed reel reels story stories banner flyer brochure render renders tour drone dron thumbnail preview scroll pin pins
    clip clips toast modal card cards badge dashboard widget widgets popup tooltip sidebar header footer dropdown checkbox slider carousel lightbox
    template templates prompt prompts script scripts log logs debug cache cookie cookies proxy server localhost wifi bluetooth usb pendrive ssd ram cpu
    jpg jpeg png webp heic svg mp4 docx xlsx pptx

    parrillas fogon fogones pileta piletas piscina piscinas climatizada climatizado jacuzzi hidromasaje hidromasajes sauna spa gimnasio laundry
    tender coworking bicicletero bicicleteros garaje garajes estacionamiento decks pergolas galerias aterrazado aterrazada
    luminosidad orientacion disposicion calefon termotanque caldera radiador radiadores estufa estufas balanceado split splits multisplit inverter
    preinstalacion calefaccion refrigeracion losa radiante hogar salamandra extractor purificador anafe horno empotrable empotrado mesada
    alacena alacenas bacha griferia monocomando vanitory mampara banera ducha bidet toilettes suite placards ropero comodin escritorio playroom
    palier recepcion estar desayunador isla despensa bodega dependencia altillo entrepiso subsuelo mansarda lofts duplex triplex
    monoambiente monoambientes plantas pasillo quintas chalets cabanas campos fraccion galpon galpones depositos nave industrial
    locales oficinas consultorios emprendimiento emprendimientos desarrollo desarrollos pozo fideicomisos inmediata posesion estrenar
    refaccionado refaccionada refaccionar demoler oportunidad inversion renta alquilado alquilada ocupado ocupada desocupado desocupada
    amueblado amueblada mascotas petfriendly profesional comercial residencial multifamiliar unifamiliar

    porcelanatos ceramicos ceramica silestone cuarzo microcemento alisado entablonado pinotea vinilico anodizado modena hermetico blindex templado
    mosquitero mosquiteros persiana persianas blackout screen roller cortina cortinas reja rejas porton automatizado automatica automatico
    ascensor ascensores montacargas rampa accesibilidad electrogeno fotovoltaico domotica cerradura electronica biometrica portero visor videoportero
    camaras monitoreo alarma cerco garita vigilancia encargado porteria totem cisterna bomba presurizadora tanque perforacion biodigestor
    desague desagues pluvial adoquinado cordon cuneta luminaria luminarias dicroicas cielorraso durlock yeso revoque ladrillo hormigon armado
    chapa teja tejas membrana impermeabilizado medianeras contrapiso carpeta ochava retiro edificabilidad fot fos

    corredor corredora corretaje inmobiliario inmobiliaria inmobiliarias matriculado matriculada tasaciones tasador valuacion relevamiento relevar
    captacion captar cartera exposicion comercializacion publicacion publicaciones aviso avisos fichas dossier informes visitas recorrido guardia
    lead leads prospecto prospectos compradora vendedora propietaria locador locadora locatario locataria inquilino inquilina garantes garantias
    fiador caucion escriturado escriturada boleto compraventa sena contraoferta aceptacion rescision prorroga renovacion cesion permutas
    financiacion financiado financiada hipotecario hipoteca creditos procrear bancario escriturable planos reglamento expensas ordinarias extraordinarias
    arba rentas municipales provinciales litoral aguas santafesinas partida dominio inhibicion gravamen embargo usufructo sucesion declaratoria
    herederos tracto abreviado escribano escribana escribania comisiones sellado sellados impuestos alias transferencia billete dolar dolares pesos
    icl ipc ajuste trimestral cuatrimestral semestral comodato autorizacion exclusividad exclusiva compartida colega colegas

    macrocentro microcentro refineria azcuenaga remedios escalada luduena matheu cura alem lisandro torre florida hostal aldeas fighiera
    bermudez beltran lagos galvez canada gomez reconquista esperanza santo tome sauce viejo rincon coronda sunchales avellaneda firmat rufino
    constitucion zavalla pujato acebal alvarez pinero sanford armstrong tortugas totoras serodino andino oliveros maciel monje pergamino caba gba
    circunvalacion rondeau francia paraguay roca alvarado callao riccheri suipacha mujica cafferata castellanos maipu laprida ayacucho necochea
    chacabuco colon pasco cochabamba montevideo zeballos segui uriburu batlle ordonez ayolas amenabar rueda virasoro wheelwright illia brown

    elegi buscas queres tenes podes haces venis decis sabes tomas subis bajas abris cerras guardas editas borras copias pegas exportas importas
    compartis envias agendas revisas probas tocas fijate chequear chequea chequeo loguear loguearse logueado logueada escaneado escaneada
    escanear reescanear geocodificar georreferenciar georreferenciacion sincronizar sincronizacion desinstalar desinstalador reinstalar
    actualizador respaldar restaurar cifrar cifrado descifrar desbloquear bloquear filtrar ordenar etiquetar etiquetado archivar desarchivar
    duplicar vincular desvincular adjuntar previsualizar
  `;

  // Tabla de correcciones frecuentes (solo errores reales de tipeo en ES/EN)
  const COMMON_TYPOS = {
    'inmoviliaria': 'inmobiliaria', 'inmobilaria': 'inmobiliaria', 'propieda': 'propiedad', 'propiedadd': 'propiedad',
    'departameto': 'departamento', 'departament': 'departamento', 'deprtamento': 'departamento',
    'alquler': 'alquiler', 'alquielr': 'alquiler', 'vnta': 'venta', 'preico': 'precio', 'presio': 'precio',
    'cochra': 'cochera', 'dormitoro': 'dormitorio', 'dorimtorio': 'dormitorio',
    'supreficie': 'superficie', 'superfice': 'superficie', 'direcion': 'dirección',
    'bario': 'barrio', 'cliete': 'cliente', 'clinte': 'cliente', 'propetario': 'propietario',
    'tasasion': 'tasación', 'tazasión': 'tasación', 'escritra': 'escritura', 'hipotca': 'hipoteca',
    'reunon': 'reunión', 'visitta': 'visita', 'llamdada': 'llamada', 'mensje': 'mensaje',
    'infomre': 'informe', 'seguimeinto': 'seguimiento', 'comercialisacion': 'comercialización',
    'contactaccion': 'contactación', 'diccionaro': 'diccionario', 'corector': 'corrector',
    'teh': 'the', 'recieve': 'receive', 'seperate': 'separate', 'occured': 'occurred', 'untill': 'until',
    'definately': 'definitely', 'accomodation': 'accommodation', 'adress': 'address', 'apartament': 'apartment',
    'proprty': 'property', 'clinet': 'client', 'meating': 'meeting', 'schedual': 'schedule'
  };

  function stripAccents(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  // Optimización RAM (v1.3.5): almacenar única forma normalizada en BASE_SET y cargar es_ar_dict.txt bajo demanda (lazy)
  const BASE_SET = new Set();
  const BASE_LIST = [];
  let _extLexiconLoaded = false;
  let _extLexiconLoading = false;

  function addWordToLexicon(rawWord, addToCoreList) {
    const clean = rawWord.trim().toLowerCase();
    if (!clean || clean.length < 3) return;
    const noAcc = stripAccents(clean);
    if (!BASE_SET.has(noAcc)) {
      BASE_SET.add(noAcc);
      if (addToCoreList) BASE_LIST.push(clean);
    }
  }

  BASE_WORDS_RAW.split(/\s+/).forEach(w => addWordToLexicon(w, true));

  async function loadExtendedLexicon() {
    if (_extLexiconLoaded || _extLexiconLoading) return;
    _extLexiconLoading = true;
    try {
      const resp = await fetch('data/es_ar_dict.txt', { cache: 'force-cache' });
      if (!resp.ok) { _extLexiconLoading = false; return; }
      const text = await resp.text();
      if (!text) { _extLexiconLoading = false; return; }
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const w = lines[i];
        if (w && w.length >= 3) addWordToLexicon(w, false);
      }
      _extLexiconLoaded = true;
      _extLexiconLoading = false;
      document.dispatchEvent(new CustomEvent('hadron:spellcheck-updated'));
    } catch (_) {
      _extLexiconLoading = false;
      // Fallback silencioso a BASE_WORDS_RAW + reglas morfológicas
    }
  }

  function isEnabled() {
    try {
      const v = localStorage.getItem(ENABLED_KEY);
      return v === null ? true : v === '1';
    } catch (_) {
      return true;
    }
  }

  function setEnabled(flag) {
    try { localStorage.setItem(ENABLED_KEY, flag ? '1' : '0'); } catch (_) {}
    document.dispatchEvent(new CustomEvent('hadron:spellcheck-updated'));
  }

  function getCustomDict() {
    try {
      const arr = JSON.parse(localStorage.getItem(DICT_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function syncCustomDictToState(list) {
    try {
      if (window.HadronApp && window.HadronApp.state) {
        window.HadronApp.state.spell_custom_dict = Array.isArray(list) ? [...list] : [];
        if (typeof window.HadronApp.markDirty === 'function') window.HadronApp.markDirty();
      }
    } catch (_) {}
  }

  function addCustomWord(word) {
    const w = String(word || '').trim().toLowerCase();
    if (!w) return;
    const list = getCustomDict();
    if (!list.includes(w)) {
      list.push(w);
      try { localStorage.setItem(DICT_KEY, JSON.stringify(list)); } catch (_) {}
      syncCustomDictToState(list);
    }
    updateDictCountBadge();
    document.dispatchEvent(new CustomEvent('hadron:spellcheck-updated'));
  }

  function importCustomDict(words, replace) {
    const incoming = Array.isArray(words)
      ? words.map(x => String(x || '').trim().toLowerCase()).filter(Boolean)
      : [];
    const base = replace ? [] : getCustomDict();
    const merged = Array.from(new Set([...base, ...incoming]));
    try { localStorage.setItem(DICT_KEY, JSON.stringify(merged)); } catch (_) {}
    if (window.HadronApp && window.HadronApp.state) {
      window.HadronApp.state.spell_custom_dict = [...merged];
    }
    updateDictCountBadge();
    document.dispatchEvent(new CustomEvent('hadron:spellcheck-updated'));
    return merged.length;
  }

  function resetCustomDict() {
    try { localStorage.removeItem(DICT_KEY); } catch (_) {}
    syncCustomDictToState([]);
    updateDictCountBadge();
    document.dispatchEvent(new CustomEvent('hadron:spellcheck-updated'));
  }

  function updateDictCountBadge() {
    const el = document.getElementById('spellCustomDictCount');
    if (el) el.textContent = String(getCustomDict().length);
  }

  // Caché ligera de nombres propios provenientes del CRM activo (clientes, propietarios, barrios, localidades)
  let _crmProperCache = null;
  let _crmProperTs = 0;
  function getCrmProperSet() {
    const now = Date.now();
    if (_crmProperCache && (now - _crmProperTs) < 5000) return _crmProperCache;
    const set = new Set();
    try {
      const st = window.HadronApp && window.HadronApp.state;
      const addTokens = (val) => {
        if (!val) return;
        String(val).split(/[^A-Za-zÁÉÍÓÚáéíóúÑñÜü]+/).forEach(tok => {
          if (tok && tok.length >= 3) set.add(stripAccents(tok.toLowerCase()));
        });
      };
      if (st) {
        (st.clients || []).forEach(c => { addTokens(c.name); addTokens(c.location); });
        (st.properties || []).forEach(p => {
          addTokens(p.ownerName);
          addTokens(p.neighborhood);
          addTokens(p.location);
          addTokens(p.address);
        });
        (st.inquiries || []).forEach(i => { addTokens(i.clientName); addTokens(i.name); addTokens(i.zone); });
      }
    } catch (_) {}
    _crmProperCache = set;
    _crmProperTs = now;
    return set;
  }

  function hasVerbInfinitive(stem) {
    if (!stem || stem.length < 2) return false;
    if (BASE_SET.has(stem + 'ar') || BASE_SET.has(stem + 'er') || BASE_SET.has(stem + 'ir')) return true;
    // Cambios ortográficos del español: qu->c (ubique->ubicar), gu->g (pague->pagar), c->z (realice->realizar), g->j (elija->elegir)
    if (stem.endsWith('qu') && BASE_SET.has(stem.slice(0, -2) + 'car')) return true;
    if (stem.endsWith('gu') && BASE_SET.has(stem.slice(0, -2) + 'gar')) return true;
    if (stem.endsWith('c') && BASE_SET.has(stem.slice(0, -1) + 'zar')) return true;
    if (stem.endsWith('j') && (BASE_SET.has(stem.slice(0, -1) + 'ger') || BASE_SET.has(stem.slice(0, -1) + 'gir'))) return true;
    if (stem.endsWith('g') && BASE_SET.has(stem.slice(0, -1) + 'guir')) return true;
    if (stem.endsWith('z') && (BASE_SET.has(stem.slice(0, -1) + 'cer') || BASE_SET.has(stem.slice(0, -1) + 'cir'))) return true;
    return false;
  }

  function hasBaseStem(stem) {
    if (!stem || stem.length < 2) return false;
    if (hasVerbInfinitive(stem)) return true;
    if (stem.length < 3) return false;
    if (
      BASE_SET.has(stem) ||
      BASE_SET.has(stem + 'o') ||
      BASE_SET.has(stem + 'a') ||
      BASE_SET.has(stem + 'e')
    ) return true;
    // Adjetivos femeninos en -a antes de -mente (ej. rapidamente -> rapido)
    if (stem.endsWith('a') && BASE_SET.has(stem.slice(0, -1) + 'o')) return true;
    return false;
  }

  function checkNormalizedWord(noAcc) {
    if (!noAcc || noAcc.length <= 2) return true;
    if (BASE_SET.has(noAcc)) return true;
    if (getCrmProperSet().has(noAcc)) return true;

    // Plural terminado en -ces -> -z (ej. veces, lapices, capaces)
    if (noAcc.length > 4 && noAcc.endsWith('ces')) {
      if (BASE_SET.has(noAcc.slice(0, -3) + 'z')) return true;
    }

    // Desinencias verbales regulares completas (-ar, -er, -ir) + tiempos compuestos/subjuntivo/voseo
    const verbEndings = [
      'aremos', 'eremos', 'iremos', 'ariamos', 'eriamos', 'iriamos',
      'abamos', 'iamos', 'aramos', 'ieramos', 'asemos', 'iesemos',
      'arian', 'erian', 'irian', 'arias', 'erias', 'irias',
      'aran', 'eran', 'iran', 'aras', 'eras', 'iras',
      'aria', 'eria', 'iria', 'aron', 'ieron', 'ando', 'iendo', 'yendo',
      'ados', 'adas', 'idos', 'idas', 'ado', 'ada', 'ido', 'ida',
      'aban', 'abas', 'aba', 'ian', 'ias', 'ia',
      'amos', 'emos', 'imos', 'aste', 'iste', 'ais', 'eis',
      'ara', 'era', 'ira', 'are', 'ere', 'ire', 'ase', 'iese', 'iera', 'ieran', 'ieras',
      'an', 'en', 'as', 'es', 'is', 'io', 'a', 'e', 'o', 'i'
    ];
    for (const end of verbEndings) {
      if (noAcc.length >= end.length + 2 && noAcc.endsWith(end)) {
        const stem = noAcc.slice(0, -end.length);
        if (hasVerbInfinitive(stem)) return true;
      }
    }

    // Reglas morfológicas nominales, adjetivales y adverbiales ES/EN
    const nounAdjSuffixes = [
      'amientos', 'imientos', 'amiento', 'imiento', 'aciones', 'iciones', 'acion', 'icion',
      'bilidades', 'bilidad', 'idades', 'idad', 'dades', 'dad', 'tades', 'tad',
      'mente', 'ismos', 'ismo', 'istas', 'ista',
      'isimos', 'isimas', 'isimo', 'isima', 'adores', 'adoras', 'ador', 'adora',
      'itos', 'itas', 'ito', 'ita', 'ciones', 'siones', 'cion', 'sion',
      'ables', 'ibles', 'able', 'ible', 'bles', 'ble',
      'icos', 'icas', 'ico', 'ica', 'osos', 'osas', 'oso', 'osa',
      'ivos', 'ivas', 'ivo', 'iva', 'arios', 'arias', 'ario', 'aria',
      'ales', 'al', 'es', 's', 'os', 'as', 'a', 'o', 'e',
      'ing', 'ed', 'er', 'ly'
    ];
    for (const suf of nounAdjSuffixes) {
      if (noAcc.length > suf.length + 2 && noAcc.endsWith(suf)) {
        const stem = noAcc.slice(0, -suf.length);
        if (hasBaseStem(stem)) return true;
      }
    }
    return false;
  }

  function isKnownWord(word) {
    if (!word || word.length <= 2) return true;
    if (/^\d+$/.test(word)) return true;
    // Ignorar siglas/acronimos en mayusculas o mixtos con numeros (ej. PH, USD, API, TGI, 24HS, M2, DVH)
    if (/^[A-ZÁÉÍÓÚÑÜ0-9]{2,}$/.test(word)) return true;
    // Ignorar nombres propios capitalizados (ej. Rosario, Funes, Oroño, Pellegrini, Juan, González)
    if (/^[A-ZÁÉÍÓÚÑÜ][a-záéíóúñü]+$/.test(word)) return true;

    const low = word.toLowerCase();
    if (COMMON_TYPOS[low]) return false;

    const custom = getCustomDict();
    if (custom.includes(low)) return true;

    const noAcc = stripAccents(low);
    if (BASE_SET.has(low) || checkNormalizedWord(noAcc)) return true;

    // Pronombres enclíticos unidos al verbo (ej. ubicarse, encontrándose, contactarnos, mostrarle, alquilarse)
    const enclitics = ['selo', 'sela', 'selos', 'selas', 'noslo', 'nosla', 'nos', 'los', 'las', 'les', 'se', 'me', 'te', 'le', 'lo', 'la'];
    for (const enc of enclitics) {
      if (noAcc.length > enc.length + 3 && noAcc.endsWith(enc)) {
        const base = noAcc.slice(0, -enc.length);
        if (checkNormalizedWord(base)) return true;
      }
    }
    return false;
  }

  function damerau(a, b) {
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 2) return 99;
    const dp = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
    for (let i = 0; i <= la; i++) dp[i][0] = i;
    for (let j = 0; j <= lb; j++) dp[0][j] = j;
    for (let i = 1; i <= la; i++) {
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
        }
      }
    }
    return dp[la][lb];
  }

  function getSuggestions(word) {
    const low = String(word || '').toLowerCase();
    const out = [];
    if (COMMON_TYPOS[low]) out.push(COMMON_TYPOS[low]);

    const q = stripAccents(low);
    const candidates = [];
    const pool = [...getCustomDict(), ...BASE_LIST];
    for (const cand of pool) {
      if (cand === low || out.includes(cand)) continue;
      if (Math.abs(cand.length - q.length) > 2) continue;
      const d = damerau(q, stripAccents(cand));
      if (d <= 2) candidates.push({ word: cand, dist: d });
    }
    candidates.sort((a, b) => a.dist - b.dist || a.word.length - b.word.length);
    for (const c of candidates) {
      if (!out.includes(c.word)) out.push(c.word);
      if (out.length >= 5) break;
    }
    return out;
  }

  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Anota HTML ya renderizado (ej. líneas de Notas) envolviendo palabras mal escritas con subrayado rojo ondulado
  function annotateHtml(html) {
    if (!isEnabled() || !html) return html;
    if (!_extLexiconLoaded && !_extLexiconLoading) loadExtendedLexicon();
    // Procesar solo segmentos fuera de etiquetas HTML (<...>) y fuera de entidades (&...;)
    return String(html).replace(/(<[^>]+>|&[a-zA-Z0-9#]+;)|([A-Za-zÁÉÍÓÚáéíóúÑñÜü]{3,})/g, (match, tagOrEnt, word) => {
      if (tagOrEnt) return tagOrEnt;
      if (!word || isKnownWord(word)) return match;
      return `<span class="hadron-misspelled" data-spell-word="${escHtml(word)}">${match}</span>`;
    });
  }

  function findMisspelledInText(text) {
    if (!isEnabled() || !text) return [];
    const cleanText = String(text)
      .replace(/\b(?:https?:\/\/|www\.)[^\s<>"'`)]+/gi, ' ')
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, ' ');
    const found = [];
    const seen = new Set();
    const re = /[A-Za-zÁÉÍÓÚáéíóúÑñÜü]{3,}/g;
    let m;
    while ((m = re.exec(cleanText)) !== null) {
      const w = m[0];
      const low = w.toLowerCase();
      if (!seen.has(low) && !isKnownWord(w)) {
        seen.add(low);
        found.push(w);
        if (found.length >= 12) break;
      }
    }
    return found;
  }

  // Popover flotante único que aparece al pasar el mouse sobre cualquier palabra subrayada en rojo
  let popoverEl = null;
  let hideTimer = null;
  let activeReplaceCb = null;

  function ensurePopover() {
    if (popoverEl) return popoverEl;
    popoverEl = document.createElement('div');
    popoverEl.id = 'hadronSpellPopover';
    popoverEl.className = 'hidden fixed z-[80] min-w-[185px] max-w-[260px] rounded-xl bg-[#242426] border border-white/15 shadow-2xl p-1.5 text-xs';
    popoverEl.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    popoverEl.addEventListener('mouseleave', () => scheduleHide());
    document.body.appendChild(popoverEl);
    return popoverEl;
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (popoverEl) popoverEl.classList.add('hidden');
    }, 220);
  }

  function showPopoverForElement(targetEl, word, onReplace) {
    clearTimeout(hideTimer);
    const pop = ensurePopover();
    activeReplaceCb = onReplace;
    const suggs = getSuggestions(word);

    pop.innerHTML = `
      <div class="px-2 py-1 text-[10px] uppercase tracking-wider text-[#8e8e93] border-b border-white/10 mb-1 flex items-center justify-between gap-2">
        <span>Ortografía (ES/EN)</span>
        <span class="font-mono-code text-[#ff6961] truncate max-w-[90px]">${escHtml(word)}</span>
      </div>
      <div class="space-y-0.5">
        ${suggs.length ? suggs.map(s => `
          <button type="button" data-spell-fix="${escHtml(s)}" class="w-full text-left px-2 py-1.5 rounded-lg text-white hover:bg-[#0a84ff]/30 font-medium transition">${escHtml(s)}</button>
        `).join('') : '<div class="px-2 py-1.5 text-[11px] text-[#98989d]">Sin sugerencias cercanas</div>'}
      </div>
      <div class="border-t border-white/10 mt-1 pt-1">
        <button type="button" data-spell-add="${escHtml(word)}" class="w-full text-left px-2 py-1.5 rounded-lg text-[11px] text-[#64d2ff] hover:bg-white/10 transition">+ Agregar al diccionario</button>
      </div>
    `;

    pop.querySelectorAll('[data-spell-fix]').forEach(btn => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const fix = btn.dataset.spellFix;
        if (typeof activeReplaceCb === 'function') activeReplaceCb(word, fix);
        pop.classList.add('hidden');
      });
    });
    pop.querySelector('[data-spell-add]')?.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      addCustomWord(word);
      pop.classList.add('hidden');
      window.HadronApp?.toast?.(`"${word}" agregada al diccionario personal`, 'info');
    });

    const rect = targetEl.getBoundingClientRect();
    pop.classList.remove('hidden');
    const popW = pop.offsetWidth || 210;
    const popH = pop.offsetHeight || 160;
    let left = rect.left;
    let top = rect.bottom + 6;
    if (left + popW > window.innerWidth - 12) left = Math.max(12, window.innerWidth - popW - 12);
    if (top + popH > window.innerHeight - 12) top = Math.max(12, rect.top - popH - 6);
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  // Campos de texto largo donde actúa el corrector (D-01: excluye direcciones, nombres de clientes y códigos cortos)
  const LONG_TEXTAREA_IDS = new Set([
    'mpDesc', 'mpPostText', 'fTrackingNotes', 'fObservations', 'fDescription',
    'speechBody', 'edInqNotes', 'inqNotes', 'edClNotes', 'clNotes',
    'mtDesc', 'mtNotes', 'nqcClientNotes', 'edWkNotes'
  ]);

  function bindLongTextareas() {
    document.querySelectorAll('textarea').forEach((ta) => {
      if (ta.dataset.hadronSpellBound) return;
      if (ta.id === 'noteBodyInput') return; // Notas usa su propio renderizado línea por línea
      if (ta.id === 'p2pTicketInput' || ta.id === 'p2pTicketOutput') return;
      if (ta.readOnly || ta.dataset.noSpellcheck === 'true' || ta.getAttribute('spellcheck') === 'false') return;
      if (ta.id && !LONG_TEXTAREA_IDS.has(ta.id) && (Number(ta.rows) || 2) < 2) return;
      ta.dataset.hadronSpellBound = '1';

      const bar = document.createElement('div');
      bar.className = 'hadron-spell-bar hidden mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#98989d]';
      ta.insertAdjacentElement('afterend', bar);

      const updateBar = () => {
        if (!isEnabled()) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
        const wrong = findMisspelledInText(ta.value);
        if (!wrong.length) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
        bar.classList.remove('hidden');
        bar.innerHTML = `<span class="text-[10px] text-[#8e8e93]">Ortografía:</span>` +
          wrong.map(w => `<span class="hadron-misspelled px-1 rounded bg-[#ff453a]/10 text-[#ffb3ae]" data-spell-word="${escHtml(w)}">${escHtml(w)}</span>`).join('');
        bar.querySelectorAll('.hadron-misspelled').forEach(sp => {
          sp.addEventListener('mouseenter', () => {
            showPopoverForElement(sp, sp.dataset.spellWord, (oldW, newW) => {
              const escaped = oldW.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              ta.value = ta.value.replace(new RegExp(`\\b${escaped}\\b`, 'i'), newW);
              ta.dispatchEvent(new Event('input', { bubbles: true }));
              ta.dispatchEvent(new Event('change', { bubbles: true }));
              updateBar();
            });
          });
          sp.addEventListener('mouseleave', () => scheduleHide());
        });
      };

      let deb = null;
      ta.addEventListener('focus', () => { if (isEnabled() && !_extLexiconLoaded && !_extLexiconLoading) loadExtendedLexicon(); }, { once: true });
      ta.addEventListener('input', () => {
        if (isEnabled() && !_extLexiconLoaded && !_extLexiconLoading) loadExtendedLexicon();
        clearTimeout(deb); deb = setTimeout(updateBar, 320);
      });
      ta.addEventListener('blur', updateBar);
      document.addEventListener('hadron:spellcheck-updated', updateBar);
    });
  }

  function bindGlobalNoteHover() {
    document.addEventListener('mouseover', (e) => {
      const sp = e.target && e.target.closest ? e.target.closest('#noteLiveLines .hadron-misspelled, #notePreviewPane .hadron-misspelled') : null;
      if (!sp) return;
      const word = sp.dataset.spellWord;
      if (!word) return;
      showPopoverForElement(sp, word, (oldW, newW) => {
        if (window.HadronNotes && typeof window.HadronNotes.replaceMisspelledWord === 'function') {
          window.HadronNotes.replaceMisspelledWord(oldW, newW);
        }
      });
    });
    document.addEventListener('mouseout', (e) => {
      const sp = e.target && e.target.closest ? e.target.closest('#noteLiveLines .hadron-misspelled, #notePreviewPane .hadron-misspelled') : null;
      if (sp) scheduleHide();
    });
  }

  function bindOptionsControls() {
    const chk = document.getElementById('optSpellcheckEnabled');
    const resetBtn = document.getElementById('btnResetSpellDict');
    if (chk) {
      chk.checked = isEnabled();
      chk.addEventListener('change', () => {
        setEnabled(chk.checked);
        if (window.HadronNotes) window.HadronNotes.renderEditor?.();
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        const count = getCustomDict().length;
        if (!count) {
          window.HadronApp?.toast?.('El diccionario personal ya está vacío.', 'info');
          return;
        }
        const ok = window.HadronConfirm
          ? await window.HadronConfirm('Reiniciar diccionario ortográfico', `¿Eliminar las ${count} palabra(s) agregadas manualmente a tu diccionario personal?`, 'Reiniciar diccionario', true)
          : true;
        if (!ok) return;
        resetCustomDict();
        if (window.HadronNotes) window.HadronNotes.renderEditor?.();
        window.HadronApp?.toast?.('Diccionario ortográfico reiniciado.', 'success');
      });
    }
    updateDictCountBadge();
  }

  function init() {
    // Carga diferida (lazy): es_ar_dict.txt solo se carga al abrir Notas o enfocar un campo de texto largo
    bindLongTextareas();
    bindGlobalNoteHover();
    bindOptionsControls();
    document.addEventListener('hadron:spellcheck-updated', () => {
      if (window.HadronNotes && window.HadronNotes.renderEditor) window.HadronNotes.renderEditor();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 120));
  } else {
    setTimeout(init, 120);
  }

  window.HadronSpellcheck = {
    isEnabled,
    setEnabled,
    getCustomDict,
    addCustomWord,
    importCustomDict,
    resetCustomDict,
    loadExtendedLexicon,
    isKnownWord,
    getSuggestions,
    annotateHtml,
    findMisspelledInText,
    refreshCounter: updateDictCountBadge
  };
})();
