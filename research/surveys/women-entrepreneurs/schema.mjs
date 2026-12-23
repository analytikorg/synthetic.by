const yesNo = [["yes", "Да"], ["no", "Нет"]];
const skip = ["skip", "Предпочитаю не отвечать"];
const frequency = [
  ["never", "Ни разу"], ["once", "Один раз"], ["several", "Несколько раз"],
  ["often", "Примерно раз в неделю или чаще"], ["unsure", "Не помню или затрудняюсь ответить"], skip,
];
const question = (id, label, options = frequency) => ({ id, label, options });

export const survey = {
  id: "women-entrepreneurs",
  version: 1,
  title: "Как предпринимательницы ведут бизнес в Беларуси",
  path: "/research/surveys/women-entrepreneurs/",
  screening: [
    question("adult_woman", "Вам 18 лет или больше и вы относите себя к женщинам?", yesNo),
    question("owner_by", "Вы владеете или совладеете действующим бизнесом, основная деятельность которого ведётся в Беларуси? Учитывается и работа на себя без сотрудников.", yesNo),
    question("decisions", "Вы лично участвуете в текущих решениях по этому бизнесу?", yesNo),
  ],
  sections: [
    { title: "О вас и вашем бизнесе", questions: [
      question("age", "Ваш возраст", [["18_29", "18–29 лет"], ["30_39", "30–39 лет"], ["40_49", "40–49 лет"], ["50_59", "50–59 лет"], ["60_plus", "60 лет и старше"], skip]),
      question("education", "Ваш самый высокий завершённый уровень образования", [["school", "Общее среднее или ниже"], ["vocational", "Профессионально-техническое"], ["secondary_special", "Среднее специальное"], ["higher", "Высшее"], ["postgraduate", "Послевузовское"], skip]),
      question("location", "В каком населённом пункте вы обычно работаете над этим бизнесом?", [["minsk", "Минск"], ["regional", "Другой областной центр"], ["town", "Другой город или городской посёлок"], ["rural", "Сельский населённый пункт"], ["varies", "По-разному, одного места нет"], skip]),
      question("sector", "Основное направление вашего бизнеса", [["trade", "Торговля"], ["consumer_services", "Услуги для населения"], ["business_services", "Услуги для организаций"], ["production", "Производство или строительство"], ["agriculture", "Сельское хозяйство"], ["other", "Другое"], skip]),
      question("tenure", "Как давно работает этот бизнес?", [["under_one", "Менее года"], ["one_three", "1–3 полных года"], ["four_seven", "4–7 полных лет"], ["eight_plus", "Восемь лет и больше"], skip]),
      question("staff", "Сколько наёмных работников регулярно заняты в вашем бизнесе сейчас, если не считать вас и совладелиц или совладельцев?", [["zero", "Ни одного"], ["one_four", "1–4"], ["five_nine", "5–9"], ["ten_plus", "10 и больше"], skip]),
    ] },
    { title: "Повседневная работа", introduction: "Вспомните последние три месяца. Как часто вы делали каждое из перечисленного?", questions: [
      question("promote_online", "Продвигали товары или услуги бизнеса в интернете?"),
      question("peer_advice", "Обращались за советом по рабочему вопросу к другим предпринимателям?"),
      question("delay_break", "Продолжали работать в день, когда собирались отдохнуть?"),
      question("seek_new_clients", "Искали новых клиентов для бизнеса?"),
      question("delegate_client", "Просили кого-то подменить вас в общении с клиентами?"),
      question("personal_expense", "Откладывали личную покупку, чтобы оставить деньги на расходы бизнеса?"),
      question("review_prices", "Проверяли, пора ли изменить цены на ваши товары или услуги?"),
      question("ask_family_help", "Обращались к близким за помощью по конкретной рабочей задаче?"),
      question("postpone_absence", "Откладывали личные дела, потому что некому было подменить вас в работе?"),
    ] },
  ],
};

export const questions = survey.sections.flatMap(section => section.questions);
export const byAnswer = (item, code) => item.options.find(([value]) => value === code)?.[1];
export const applies = (screening) => survey.screening.every(({ id }) => screening[id] === "yes");
